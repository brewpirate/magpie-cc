import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, EyeOff, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Sheet } from '@/components/ui/Sheet'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { Textarea } from '@/components/ui/Textarea'
import { useProjectMemory, useProjectMemoryAudit } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import type { ProjectMemoryDetail, ProjectMemoryItem } from '@/lib/schemas'

/** Badge color per memory type, so each kind of memory entry reads with a consistent hue across the list and editor. */
const MEMORY_TYPE_COLORS: Record<
  string,
  'cyan' | 'primary' | 'amber' | 'green' | 'neutral'
> = {
  user: 'cyan',
  project: 'primary',
  feedback: 'amber',
  reference: 'green',
}

/** The memory kinds a user can create or filter by; source of truth for both the {@link MemoryType} union and the type picker options. */
const MEMORY_TYPES = ['user', 'project', 'feedback', 'reference'] as const
/** The kind of a memory entry, derived from {@link MEMORY_TYPES} so the union can't drift from the selectable options. */
type MemoryType = (typeof MEMORY_TYPES)[number]

/** Working draft of the memory entry being created or edited in the editor sheet; `filename` is null for a brand-new entry and set when editing an existing one. */
interface EditorState {
  filename: string | null
  name: string
  description: string
  type: MemoryType
  body: string
}

/** Blank {@link EditorState} the editor resets to when opening "new entry" or after a successful save. */
const EMPTY_EDITOR: EditorState = {
  filename: null,
  name: '',
  description: '',
  type: 'project',
  body: '',
}

/**
 * Full CRUD panel for per-project Claude memory files on
 * `/projects/$hash`. Active memories are surfaced to Claude at session
 * start; disabled memories are moved to
 * ~/.claude/memory-backup/<encoded-cwd>/ and hidden from Claude until
 * re-enabled.
 *
 * Lifecycle stays inline because the body owns several mutations
 * (save/delete/disable/enable/auditFix) and local editor state
 * (sheet open, editor draft, view modal) that MagpieQueryCard's
 * render-prop can't expose. Chrome (title + "new memory" trigger)
 * sits in {@link MagpieCard}; the route owns the collapsed-default
 * via Magpie's manifest (large body, deferred by default).
 */
export function ProjectMemoryCard(
  props: { id: string; hash: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, ...gridProps } = props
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

  const invalidate = (): void => {
    queryClient.invalidateQueries({ queryKey: memoryQueryKey })
    queryClient.invalidateQueries({ queryKey: auditQueryKey })
  }

  const saveMutation = useMutation({
    mutationFn: (state: EditorState) => {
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
    onError: (error: Error): void => setSaveError(error.message),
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

  const openNew = (): void => {
    setEditor(EMPTY_EDITOR)
    setSheetOpen(true)
  }

  const openView = async (item: ProjectMemoryItem): Promise<void> => {
    const detail = await api.projectMemoryDetail(hash, item.filename)
    setViewDetail(detail)
  }

  const openEdit = async (item: ProjectMemoryItem): Promise<void> => {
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

  const handleSave = (): void => {
    if (!editor.name.trim()) {
      setSaveError('Name is required')
      return
    }
    saveMutation.mutate(editor)
  }

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      handleSave()
    }
  }

  const items = data?.items ?? []
  const activeItems = items.filter((memoryItem) => memoryItem.enabled)
  const backupItems = items.filter((memoryItem) => !memoryItem.enabled)
  const isOutOfSync = audit !== undefined && !audit.ok

  // "New memory" trigger sits in chrome's actions slot so the
  // primary action is reachable without scrolling into the body.
  const newMemoryAction = (
    <Button variant="ghost" size="sm" onClick={openNew}>
      <Plus size={14} className="mr-1" />
      New memory
    </Button>
  )

  return (
    <>
      <MagpieCard
        id={id}
        title="Memory"
        actions={newMemoryAction}
        defaultColSpan={12}
        defaultRowSpan={4}
        {...gridProps}
      >
        {isLoading && <SkeletonCard />}
        {!isLoading && isOutOfSync && (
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
              onClick={(): void => auditFixMutation.mutate()}
              disabled={auditFixMutation.isPending}
              className="text-amber-400 underline-offset-2 hover:underline disabled:opacity-50"
            >
              {auditFixMutation.isPending ? 'Fixing…' : 'Fix index'}
            </button>
          </div>
        )}

        {!isLoading && items.length === 0 && (
          <p className="py-6 text-center text-muted-foreground text-xs">
            No memory entries — Claude will start fresh in each session
          </p>
        )}
        {!isLoading && items.length > 0 && (
          <div className="space-y-1 pb-2">
            {activeItems.map((memoryItem) => (
              <MemoryRow
                key={memoryItem.filename}
                item={memoryItem}
                onView={(): void => {
                  void openView(memoryItem)
                }}
                onEdit={(): void => {
                  void openEdit(memoryItem)
                }}
                onDisable={(): void =>
                  disableMutation.mutate(memoryItem.filename)
                }
                onDelete={(): void =>
                  deleteMutation.mutate(memoryItem.filename)
                }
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
                {backupItems.map((memoryItem) => (
                  <MemoryRow
                    key={memoryItem.filename}
                    item={memoryItem}
                    onView={(): void => {
                      void openView(memoryItem)
                    }}
                    onEdit={(): void => {
                      void openEdit(memoryItem)
                    }}
                    onEnable={(): void =>
                      enableMutation.mutate(memoryItem.filename)
                    }
                    onDelete={(): void =>
                      deleteMutation.mutate(memoryItem.filename)
                    }
                    enabling={enableMutation.isPending}
                    deleting={deleteMutation.isPending}
                    dimmed
                  />
                ))}
              </>
            )}
          </div>
        )}
      </MagpieCard>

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
        onClose={(): void => setSheetOpen(false)}
        title={editor.filename === null ? 'New memory' : 'Edit memory'}
        width="520px"
      >
        <form
          className="space-y-4"
          onSubmit={(event: React.FormEvent): void => {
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
            <Input
              id="memory-name"
              type="text"
              value={editor.name}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setEditor((previous) => ({
                  ...previous,
                  name: event.target.value,
                }))
              }
              placeholder="e.g. Prefer short responses"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="memory-description"
              className="text-muted-foreground text-xs"
            >
              Description
            </label>
            <Input
              id="memory-description"
              type="text"
              value={editor.description}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setEditor((previous) => ({
                  ...previous,
                  description: event.target.value,
                }))
              }
              placeholder="One-line summary for relevance matching"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="memory-type"
              className="text-muted-foreground text-xs"
            >
              Type
            </label>
            <Select
              value={editor.type}
              onValueChange={(value: string): void =>
                setEditor((previous) => ({
                  ...previous,
                  type: value as MemoryType,
                }))
              }
            >
              <SelectTrigger id="memory-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MEMORY_TYPES.map((memoryType) => (
                  <SelectItem key={memoryType} value={memoryType}>
                    {memoryType}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <Textarea
              id="memory-body"
              ref={bodyRef}
              value={editor.body}
              onChange={(event: React.ChangeEvent<HTMLTextAreaElement>): void =>
                setEditor((previous) => ({
                  ...previous,
                  body: event.target.value,
                }))
              }
              rows={10}
              placeholder="Memory content in markdown…"
              className="font-mono"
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

/**
 * Read-only render of a single memory entry shown in the viewer sheet:
 * its type badge, description, and the markdown body rendered to HTML.
 * The editor sheet is the mutable counterpart; this is the preview.
 */
function MemoryViewer({
  detail,
  typeColors,
}: {
  detail: ProjectMemoryDetail
  typeColors: Record<string, 'cyan' | 'primary' | 'amber' | 'green' | 'neutral'>
}): React.ReactElement {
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
      <div className="text-foreground text-sm leading-relaxed">
        {detail.body.length > 0 ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              p: ({ children }: { children?: React.ReactNode }) => (
                <p className="my-1.5">{children}</p>
              ),
              h1: ({ children }: { children?: React.ReactNode }) => (
                <h1 className="mt-3 mb-1.5 font-semibold text-base text-foreground">
                  {children}
                </h1>
              ),
              h2: ({ children }: { children?: React.ReactNode }) => (
                <h2 className="mt-3 mb-1.5 font-semibold text-foreground text-sm">
                  {children}
                </h2>
              ),
              h3: ({ children }: { children?: React.ReactNode }) => (
                <h3 className="mt-2 mb-1 font-semibold text-muted-foreground text-sm">
                  {children}
                </h3>
              ),
              ul: ({ children }: { children?: React.ReactNode }) => (
                <ul className="my-1 ml-5 list-disc space-y-0.5">{children}</ul>
              ),
              ol: ({ children }: { children?: React.ReactNode }) => (
                <ol className="my-1 ml-5 list-decimal space-y-0.5">
                  {children}
                </ol>
              ),
              li: ({ children }: { children?: React.ReactNode }) => (
                <li className="text-foreground">{children}</li>
              ),
              a: ({
                children,
                href,
              }: {
                children?: React.ReactNode
                href?: string
              }) => (
                <a
                  href={href}
                  className="text-primary hover:underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {children}
                </a>
              ),
              strong: ({ children }: { children?: React.ReactNode }) => (
                <strong className="font-semibold text-foreground">
                  {children}
                </strong>
              ),
              em: ({ children }: { children?: React.ReactNode }) => (
                <em className="text-muted-foreground italic">{children}</em>
              ),
              blockquote: ({ children }: { children?: React.ReactNode }) => (
                <blockquote className="my-2 border-border border-l-2 pl-3 text-muted-foreground italic">
                  {children}
                </blockquote>
              ),
              code: ({
                className,
                children,
                ...rest
              }: {
                className?: string
                children?: React.ReactNode
              }): React.ReactElement => {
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
              pre: ({ children }: { children?: React.ReactNode }) => (
                <pre className="my-2 overflow-x-auto rounded border border-border bg-background/60 p-3 font-mono text-muted-foreground text-xs">
                  {children}
                </pre>
              ),
              hr: (): React.ReactElement => (
                <hr className="my-3 border-border" />
              ),
              table: ({ children }: { children?: React.ReactNode }) => (
                <div className="my-2 overflow-x-auto">
                  <table className="border-collapse text-xs">{children}</table>
                </div>
              ),
              th: ({ children }: { children?: React.ReactNode }) => (
                <th className="border border-border px-2 py-1 text-left font-semibold text-muted-foreground">
                  {children}
                </th>
              ),
              td: ({ children }: { children?: React.ReactNode }) => (
                <td className="border border-border px-2 py-1 text-foreground">
                  {children}
                </td>
              ),
            }}
          >
            {detail.body}
          </ReactMarkdown>
        ) : (
          <p className="text-muted-foreground italic">No body content</p>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{detail.filename}</p>
    </div>
  )
}

/**
 * One memory entry in the card's list: its name, type badge, and the
 * per-row actions (view, edit, enable/disable, delete). The boolean flags
 * reflect in-flight mutations so the row can show pending state, and
 * `dimmed` greys out a disabled entry.
 */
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
}): React.ReactElement {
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
        <p className="truncate text-foreground text-sm hover:text-primary">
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
