import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, EyeOff, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ProjectMemoryDetail, ProjectMemoryItem } from '@/lib/schemas'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { Sheet } from '@/components/ui/Sheet'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectMemory, useProjectMemoryAudit } from '@/hooks/useQueries'

const MEMORY_TYPE_COLORS: Record<
  string,
  'cyan' | 'purple' | 'amber' | 'green' | 'neutral'
> = {
  user: 'cyan',
  project: 'purple',
  feedback: 'amber',
  reference: 'green',
}

const MEMORY_TYPES = ['user', 'project', 'feedback', 'reference'] as const
type MemoryType = (typeof MEMORY_TYPES)[number]

interface EditorState {
  filename: string | null
  name: string
  description: string
  type: MemoryType
  body: string
}

const EMPTY_EDITOR: EditorState = {
  filename: null,
  name: '',
  description: '',
  type: 'project',
  body: '',
}

/**
 * Full CRUD panel for per-project Claude memory files. Active memories are
 * surfaced to Claude at session start; disabled memories are moved to
 * ~/.claude/memory-backup/<encoded-cwd>/ and hidden from Claude until re-enabled.
 */
export function ProjectMemoryCard({ hash }: { hash: string }) {
  const queryClient = useQueryClient()
  const { data, isLoading } = useProjectMemory(hash)
  const { data: audit } = useProjectMemoryAudit(hash)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editor, setEditor] = useState<EditorState>(EMPTY_EDITOR)
  const [saveError, setSaveError] = useState<string | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const [viewDetail, setViewDetail] = useState<ProjectMemoryDetail | null>(null)

  const memoryQueryKey = ['projectMemory', hash]
  const auditQueryKey = ['projectMemoryAudit', hash]

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: memoryQueryKey })
    queryClient.invalidateQueries({ queryKey: auditQueryKey })
  }

  const saveMutation = useMutation({
    mutationFn: async (state: EditorState) => {
      if (state.filename === null) {
        return api.projectMemoryCreate(hash, {
          name: state.name,
          description: state.description,
          type: state.type,
          body: state.body,
        })
      }
      return api.projectMemoryUpdate(hash, state.filename, {
        name: state.name,
        description: state.description,
        type: state.type,
        body: state.body,
      })
    },
    onSuccess: () => {
      invalidate()
      setSheetOpen(false)
    },
    onError: (error) => setSaveError(error.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (filename: string) => api.projectMemoryDelete(hash, filename),
    onSuccess: invalidate,
  })

  const disableMutation = useMutation({
    mutationFn: (filename: string) => api.projectMemoryDisable(hash, filename),
    onSuccess: invalidate,
  })

  const enableMutation = useMutation({
    mutationFn: (filename: string) => api.projectMemoryEnable(hash, filename),
    onSuccess: invalidate,
  })

  const auditFixMutation = useMutation({
    mutationFn: () => api.projectMemoryAuditFix(hash),
    onSuccess: invalidate,
  })

  useEffect(() => {
    if (sheetOpen) {
      setSaveError(null)
      setTimeout(() => bodyRef.current?.focus(), 50)
    }
  }, [sheetOpen])

  const openNew = () => {
    setEditor(EMPTY_EDITOR)
    setSheetOpen(true)
  }

  const openView = async (item: ProjectMemoryItem) => {
    const detail = await api.projectMemoryDetail(hash, item.filename)
    setViewDetail(detail)
  }

  const openEdit = async (item: ProjectMemoryItem) => {
    try {
      const detail = await api.projectMemoryDetail(hash, item.filename)
      setEditor({
        filename: detail.filename,
        name: detail.name,
        description: detail.description,
        type: (MEMORY_TYPES.includes(detail.type as MemoryType)
          ? detail.type
          : 'project') as MemoryType,
        body: detail.body,
      })
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Failed to load memory entry',
      )
    }
    setSheetOpen(true)
  }

  const handleSave = () => {
    if (!editor.name.trim()) {
      setSaveError('Name is required')
      return
    }
    saveMutation.mutate(editor)
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      handleSave()
    }
  }

  if (isLoading) return <SkeletonCard />

  const items = data?.items ?? []
  const activeItems = items.filter((item) => item.enabled)
  const backupItems = items.filter((item) => !item.enabled)
  const isOutOfSync = audit !== undefined && !audit.ok

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Memory</CardTitle>
          <Button variant="ghost" size="sm" onClick={openNew}>
            <Plus size={14} className="mr-1" />
            New memory
          </Button>
        </CardHeader>

        {isOutOfSync && (
          <div className="mx-4 mb-3 flex items-center justify-between rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 text-amber-400">
              <AlertTriangle size={13} />
              Index out of sync —{' '}
              {(audit?.missing.length ?? 0) > 0 &&
                `${audit?.missing.length} file${audit?.missing.length === 1 ? '' : 's'} not indexed`}
              {(audit?.missing.length ?? 0) > 0 &&
                (audit?.extra.length ?? 0) > 0 &&
                ', '}
              {(audit?.extra.length ?? 0) > 0 &&
                `${audit?.extra.length} stale entr${audit?.extra.length === 1 ? 'y' : 'ies'}`}
            </span>
            <button
              type="button"
              onClick={() => auditFixMutation.mutate()}
              disabled={auditFixMutation.isPending}
              className="text-amber-400 underline-offset-2 hover:underline disabled:opacity-50"
            >
              {auditFixMutation.isPending ? 'Fixing…' : 'Fix index'}
            </button>
          </div>
        )}

        {items.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground text-xs">
            No memory entries — Claude will start fresh in each session
          </p>
        ) : (
          <div className="space-y-1 pb-2">
            {activeItems.map((item) => (
              <MemoryRow
                key={item.filename}
                item={item}
                onView={() => openView(item)}
                onEdit={() => openEdit(item)}
                onDisable={() => disableMutation.mutate(item.filename)}
                onDelete={() => deleteMutation.mutate(item.filename)}
                disabling={disableMutation.isPending}
                deleting={deleteMutation.isPending}
              />
            ))}

            {backupItems.length > 0 && (
              <>
                {activeItems.length > 0 && (
                  <div className="mx-4 border-border border-t pt-2">
                    <p className="pb-1 text-muted-foreground text-xs">
                      Disabled
                    </p>
                  </div>
                )}
                {backupItems.map((item) => (
                  <MemoryRow
                    key={item.filename}
                    item={item}
                    onView={() => openView(item)}
                    onEdit={() => openEdit(item)}
                    onEnable={() => enableMutation.mutate(item.filename)}
                    onDelete={() => deleteMutation.mutate(item.filename)}
                    enabling={enableMutation.isPending}
                    deleting={deleteMutation.isPending}
                    dimmed
                  />
                ))}
              </>
            )}
          </div>
        )}
      </Card>

      <Modal
        open={viewDetail !== null}
        onClose={() => setViewDetail(null)}
        title={viewDetail?.name ?? ''}
      >
        {viewDetail !== null && (
          <MemoryViewer detail={viewDetail} typeColors={MEMORY_TYPE_COLORS} />
        )}
      </Modal>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editor.filename === null ? 'New memory' : 'Edit memory'}
        width="520px"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            handleSave()
          }}
          onKeyDown={handleKeyDown}
        >
          <div className="space-y-1">
            <label
              htmlFor="memory-name"
              className="text-muted-foreground text-xs"
            >
              Name
            </label>
            <input
              id="memory-name"
              type="text"
              value={editor.name}
              onChange={(event) =>
                setEditor((previous) => ({
                  ...previous,
                  name: event.target.value,
                }))
              }
              placeholder="e.g. Prefer short responses"
              className="w-full rounded border border-border bg-muted px-3 py-2 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="memory-description"
              className="text-muted-foreground text-xs"
            >
              Description
            </label>
            <input
              id="memory-description"
              type="text"
              value={editor.description}
              onChange={(event) =>
                setEditor((previous) => ({
                  ...previous,
                  description: event.target.value,
                }))
              }
              placeholder="One-line summary for relevance matching"
              className="w-full rounded border border-border bg-muted px-3 py-2 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="memory-type"
              className="text-muted-foreground text-xs"
            >
              Type
            </label>
            <select
              id="memory-type"
              value={editor.type}
              onChange={(event) =>
                setEditor((previous) => ({
                  ...previous,
                  type: event.target.value as MemoryType,
                }))
              }
              className="w-full rounded border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            >
              {MEMORY_TYPES.map((memoryType) => (
                <option key={memoryType} value={memoryType}>
                  {memoryType}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="memory-body"
              className="text-muted-foreground text-xs"
            >
              Body
              <span className="ml-2 text-muted-foreground">
                Cmd+Enter to save
              </span>
            </label>
            <textarea
              id="memory-body"
              ref={bodyRef}
              value={editor.body}
              onChange={(event) =>
                setEditor((previous) => ({
                  ...previous,
                  body: event.target.value,
                }))
              }
              rows={10}
              placeholder="Memory content in markdown…"
              className="w-full rounded border border-border bg-muted px-3 py-2 font-mono text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary"
            />
          </div>

          {saveError !== null && (
            <p className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-400 text-xs">
              {saveError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSheetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  )
}

function MemoryViewer({
  detail,
  typeColors,
}: {
  detail: ProjectMemoryDetail
  typeColors: Record<string, 'cyan' | 'purple' | 'amber' | 'green' | 'neutral'>
}) {
  const badgeColor = typeColors[detail.type] ?? 'neutral'

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Badge color={badgeColor}>{detail.type || 'unknown'}</Badge>
        {detail.description.length > 0 && (
          <span className="text-muted-foreground text-sm">
            {detail.description}
          </span>
        )}
      </div>
      <div className="text-sm text-foreground leading-relaxed">
        {detail.body.length > 0 ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              p: ({ children }) => <p className="my-1.5">{children}</p>,
              h1: ({ children }) => (
                <h1 className="mb-1.5 mt-3 font-semibold text-base text-foreground">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="mb-1.5 mt-3 font-semibold text-sm text-foreground">
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="mb-1 mt-2 font-semibold text-sm text-muted-foreground">
                  {children}
                </h3>
              ),
              ul: ({ children }) => (
                <ul className="my-1 ml-5 list-disc space-y-0.5">{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className="my-1 ml-5 list-decimal space-y-0.5">
                  {children}
                </ol>
              ),
              li: ({ children }) => (
                <li className="text-foreground">{children}</li>
              ),
              a: ({ children, href }) => (
                <a
                  href={href}
                  className="text-primary hover:underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {children}
                </a>
              ),
              strong: ({ children }) => (
                <strong className="font-semibold text-foreground">
                  {children}
                </strong>
              ),
              em: ({ children }) => (
                <em className="italic text-muted-foreground">{children}</em>
              ),
              blockquote: ({ children }) => (
                <blockquote className="my-2 border-border border-l-2 pl-3 italic text-muted-foreground">
                  {children}
                </blockquote>
              ),
              code: ({ className, children, ...rest }) => {
                const isBlock =
                  (rest as { node?: unknown }).node &&
                  /\n/.test(String(children))
                if (isBlock) {
                  return (
                    <code className={`block ${className ?? ''}`}>
                      {children}
                    </code>
                  )
                }
                return (
                  <code className="rounded bg-background/60 px-1 py-0.5 font-mono text-[0.85em] text-status-cyan">
                    {children}
                  </code>
                )
              },
              pre: ({ children }) => (
                <pre className="my-2 overflow-x-auto rounded border border-border bg-background/60 p-3 font-mono text-muted-foreground text-xs">
                  {children}
                </pre>
              ),
              hr: () => <hr className="my-3 border-border" />,
              table: ({ children }) => (
                <div className="my-2 overflow-x-auto">
                  <table className="border-collapse text-xs">{children}</table>
                </div>
              ),
              th: ({ children }) => (
                <th className="border border-border px-2 py-1 text-left font-semibold text-muted-foreground">
                  {children}
                </th>
              ),
              td: ({ children }) => (
                <td className="border border-border px-2 py-1 text-foreground">
                  {children}
                </td>
              ),
            }}
          >
            {detail.body}
          </ReactMarkdown>
        ) : (
          <p className="italic text-muted-foreground">No body content</p>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{detail.filename}</p>
    </div>
  )
}

function MemoryRow({
  item,
  onView,
  onEdit,
  onDisable,
  onEnable,
  onDelete,
  disabling = false,
  enabling = false,
  deleting = false,
  dimmed = false,
}: {
  item: ProjectMemoryItem
  onView: () => void
  onEdit: () => void
  onDisable?: () => void
  onEnable?: () => void
  onDelete: () => void
  disabling?: boolean
  enabling?: boolean
  deleting?: boolean
  dimmed?: boolean
}) {
  const badgeColor = MEMORY_TYPE_COLORS[item.type] ?? 'neutral'

  return (
    <div
      className={`flex items-start gap-3 px-4 py-2 transition-opacity hover:bg-muted ${dimmed ? 'opacity-50' : ''}`}
    >
      <Badge color={badgeColor} className="mt-0.5 shrink-0">
        {item.type || 'unknown'}
      </Badge>
      <button
        type="button"
        onClick={onView}
        className="min-w-0 flex-1 text-left"
      >
        <p className="truncate text-sm text-foreground hover:text-primary">
          {item.name || item.filename}
        </p>
        {item.description.length > 0 && (
          <p className="truncate text-muted-foreground text-xs">
            {item.description}
          </p>
        )}
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onEdit}
          title="Edit"
          className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
        >
          <Pencil size={13} />
        </button>
        {onDisable !== undefined && (
          <button
            type="button"
            onClick={onDisable}
            disabled={disabling}
            title="Disable (moves to backup)"
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-amber-400 disabled:opacity-40"
          >
            <EyeOff size={13} />
          </button>
        )}
        {onEnable !== undefined && (
          <button
            type="button"
            onClick={onEnable}
            disabled={enabling}
            title="Re-enable"
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-green-400 disabled:opacity-40"
          >
            <Play size={13} />
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          disabled={deleting}
          title="Delete permanently"
          className="rounded p-1 text-muted-foreground transition-colors hover:bg-card hover:text-status-red disabled:opacity-40"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  )
}
