import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { Check, ChevronDown, ExternalLink, Pencil, Plus, X } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { Bar, BarChart, Brush, XAxis, YAxis } from 'recharts'
import remarkGfm from 'remark-gfm'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { SessionTimelineChart } from '@/components/panels/command/SessionTimelineChart'
import { SESSION_TIMELINE_CHART_CONFIG } from '@/lib/chartConfigs'
import {
  useAttachTag,
  useCreateTag,
  useDetachTag,
  useRenameSession,
  useSessionDetails,
  useTags,
} from '@/hooks/useQueries'
import { api, type SessionEvent, type Subagent, type Tag } from '@/lib/api'

export const Route = createFileRoute('/sessions/$id')({
  component: SessionDetailPage,
})

interface ProjectListItem {
  cwd: string
  session_count: number
  last_active: string | null
}

// Subset of the session row returned by GET /sessions/:id. Issue #113
// extends the server response with user_title and tags via LEFT JOIN +
// attachTagsToSessions, so both fields are present after Phase 1 ships.
interface SessionMeta {
  session_id: string
  title: string | null
  user_title: string | null
  tags: Tag[]
}

function shortenCwd(cwd: string | null): string {
  if (!cwd) return '—'
  return cwd.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~')
}

function relTime(ts: string | null | undefined) {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return `${Math.floor(d / 86_400_000)}d ago`
}

function SessionDetailPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pickerOpen, setPickerOpen] = useState(false)
  // brushed window in event-index space (null = full session)
  const [brushRange, setBrushRange] = useState<{
    start: number
    end: number
  } | null>(null)
  const [timelineMode, setTimelineMode] = useState<TimelineMode>('counts')
  const [liveState, setLiveState] = useState<
    'connecting' | 'live' | 'idle' | 'off'
  >('off')
  const [openAgent, setOpenAgent] = useState<Subagent | null>(null)

  const queryKey = useMemo(() => ['session-conversation', id], [id])
  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => api.sessionConversation(id, { limit: 5000 }),
    staleTime: 30_000,
  })

  // Stabilize the events array passed to ConversationPane. Without useMemo,
  // every page re-render produces a new slice() (or, in the unbrushed case,
  // a stable but propagated ref) — but the slice case in particular created
  // a fresh array per render. This caches it across renders that don't
  // actually change events or brush.
  const visibleEvents = useMemo(() => {
    if (!data) return [] as SessionEvent[]
    return brushRange
      ? data.events.slice(brushRange.start, brushRange.end + 1)
      : data.events
  }, [data, brushRange])

  useEffect(() => {
    if (!data) return
    const since = data.events.length
    const url = `/api/sessions/${id}/conversation/stream?since_index=${since}`
    const es = new EventSource(url)
    setLiveState('connecting')

    es.addEventListener('ready', () => setLiveState('live'))

    es.addEventListener('event', (e) => {
      try {
        const ev = JSON.parse((e as MessageEvent).data) as SessionEvent
        queryClient.setQueryData<typeof data>(queryKey, (prev) => {
          if (!prev) return prev
          // Skip duplicates if user reloads — match by event_index
          if (prev.events.some((p) => p.event_index === ev.event_index))
            return prev
          return {
            ...prev,
            total: prev.total + 1,
            events: [...prev.events, ev],
          }
        })
      } catch {
        /* malformed message — ignore */
      }
    })

    es.addEventListener('idle', () => {
      setLiveState('idle')
      es.close()
    })

    es.addEventListener('end', () => {
      setLiveState('off')
      es.close()
    })

    es.addEventListener('error', () => {
      // Browser auto-reconnects on transient errors. Mark off when fully closed.
      if (es.readyState === EventSource.CLOSED) setLiveState('off')
    })

    return () => {
      es.close()
      setLiveState('off')
    }
  }, [id, data, data?.events.length, queryClient, queryKey])

  const { data: recent } = useQuery<{ projects: ProjectListItem[] }>({
    queryKey: ['recent-sessions'],
    queryFn: () =>
      fetch('/api/sessions?limit=20').then((r) => r.json()) as Promise<{
        projects: ProjectListItem[]
      }>,
    staleTime: 60_000,
  })

  // Session metadata (title / user_title / tags) — drives the inline rename
  // and tag picker in SessionHeader. Kept separate from the conversation
  // query above so the header surfaces fresh tag/title state independent of
  // the event stream's load cycle.
  const { data: detailEnvelope } = useSessionDetails(id)
  const sessionMeta = (detailEnvelope as { session?: SessionMeta } | undefined)
    ?.session

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-screen-2xl px-6 py-6">
        <SessionHeader
          sessionId={id}
          cwd={data?.cwd ?? null}
          eventCount={data?.total}
          firstEventTs={data?.events?.[0]?.timestamp}
          lastEventTs={data?.events?.[data.events.length - 1]?.timestamp}
          liveState={liveState}
          onPickAnother={() => setPickerOpen(!pickerOpen)}
          pickerOpen={pickerOpen}
          recentSessions={
            (
              recent as {
                sessions?: Array<{
                  session_id: string
                  cwd: string | null
                  started_at: string | null
                  total_tokens: number
                }>
              }
            )?.sessions ?? []
          }
          onPick={(sid) => {
            setPickerOpen(false)
            navigate({ to: '/sessions/$id', params: { id: sid } })
          }}
          title={sessionMeta?.title ?? null}
          userTitle={sessionMeta?.user_title ?? null}
          tags={sessionMeta?.tags ?? []}
        />

        {isLoading && (
          <div className="mt-6 font-mono text-sm text-muted-foreground">
            Loading conversation…
          </div>
        )}
        {error && (
          <div className="mt-6 font-mono text-sm text-status-red">
            Failed to load:{' '}
            {error instanceof Error ? error.message : String(error)}
          </div>
        )}
        {data && data.events.length === 0 && (
          <div className="mt-6 font-mono text-sm text-muted-foreground">
            No events in this session — JSONL exists but has no parseable lines.
          </div>
        )}
        {data && data.events.length > 0 && (
          <>
            <SubagentsSection parentSessionId={id} onOpen={setOpenAgent} />
            <Timeline
              sessionId={id}
              events={data.events}
              brushRange={brushRange}
              onBrushChange={setBrushRange}
              mode={timelineMode}
              onModeChange={setTimelineMode}
              onOpenAgent={(agentId) => {
                if (!agentId) return
                const cached = queryClient.getQueryData<{
                  subagents: Subagent[]
                }>(['session-subagents', id])
                const sa = cached?.subagents.find((s) => s.agent_id === agentId)
                if (sa) setOpenAgent(sa)
              }}
            />
            <WindowSummary
              events={data.events}
              brushRange={brushRange}
              onClear={() => setBrushRange(null)}
              sessionId={id}
            />
            <ConversationPane events={visibleEvents} />
          </>
        )}
        {openAgent && (
          <SubagentDrawer
            parentSessionId={id}
            subagent={openAgent}
            onClose={() => setOpenAgent(null)}
          />
        )}
      </div>
    </div>
  )
}

// ─── Subagents section ────────────────────────────────────────────────────

function fmtDuration(ms: number | null): string {
  if (ms == null) return '—'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)}m`
  return `${(ms / 3_600_000).toFixed(1)}h`
}

// Pass-through from each subagent's `.meta.json#agentType`; sync code does not enumerate
// these keys, so unknown values fall through to neutral styling via agentTypeClass().
const AGENT_TYPE_COLOR: Record<string, string> = {
  Explore: 'text-status-cyan border-status-cyan/30 bg-status-cyan/5',
  'general-purpose':
    'text-status-amber border-status-amber/30 bg-status-amber/5',
  Plan: 'text-primary border-primary/30 bg-primary/5',
  Agent: 'text-primary border-primary/30 bg-primary/5',
}
function agentTypeClass(t: string | null): string {
  if (!t) return 'text-muted-foreground border-border bg-muted'
  return AGENT_TYPE_COLOR[t] ?? 'text-muted-foreground border-border bg-muted'
}

function SubagentsSection({
  parentSessionId,
  onOpen,
}: {
  parentSessionId: string
  onOpen: (sa: Subagent) => void
}) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['session-subagents', parentSessionId],
    queryFn: () => api.sessionSubagents(parentSessionId),
    staleTime: 60_000,
  })

  if (isError)
    return (
      <div className="mt-4 rounded-xl border border-status-red/30 bg-status-red/5 px-4 py-3 font-mono text-status-red text-xs">
        Failed to load subagents:{' '}
        {error instanceof Error ? error.message : String(error)}
      </div>
    )
  if (isLoading || !data || data.subagents.length === 0) return null

  const subagents = data.subagents
  const totalTokens = subagents.reduce((s, sa) => s + sa.total_tokens, 0)

  return (
    <div className="mt-4 rounded-xl border border-border bg-card p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <div className="font-mono text-muted-foreground text-xs">
          <span className="kicker">Subagents</span>
          <span className="ml-2">
            {subagents.length} dispatched · {fmtTokens(totalTokens)} tokens
          </span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
        {subagents.map((sa) => (
          <button
            type="button"
            key={sa.agent_id}
            onClick={() => onOpen(sa)}
            className="group rounded-lg border border-border bg-background/40 p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted"
          >
            <div className="mb-1 flex items-start justify-between gap-2">
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${agentTypeClass(sa.agent_type)}`}
              >
                {sa.agent_type ?? 'agent'}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground group-hover:text-muted-foreground">
                {fmtDuration(sa.duration_ms)} · {fmtTokens(sa.total_tokens)}↓
              </span>
            </div>
            <div className="line-clamp-2 text-muted-foreground text-xs group-hover:text-foreground">
              {sa.description ?? (
                <span className="text-muted-foreground italic">
                  no description
                </span>
              )}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-muted-foreground">
              {sa.event_count} events ·{' '}
              {sa.started_at
                ? new Date(sa.started_at).toLocaleTimeString()
                : '?'}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

function SubagentDrawer({
  parentSessionId,
  subagent,
  onClose,
}: {
  parentSessionId: string
  subagent: Subagent
  onClose: () => void
}) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['subagent-conversation', parentSessionId, subagent.agent_id],
    queryFn: () =>
      api.subagentConversation(parentSessionId, subagent.agent_id, {
        limit: 5000,
      }),
    staleTime: 30_000,
  })

  // Esc to close + body-scroll lock
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const tiers = useMemo(
    () => (data ? computeTokenTiers(data.events) : { p50: 0, p75: 0, p95: 0 }),
    [data],
  )

  const headerId = `subagent-drawer-title-${subagent.agent_id}`

  return (
    <div className="fixed inset-0 z-40 flex">
      <button
        type="button"
        className="absolute inset-0 bg-black/60"
        aria-label="Close"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headerId}
        className="ml-auto flex h-full w-full max-w-3xl flex-col overflow-hidden border-border border-l bg-background"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-border border-b px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2">
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${agentTypeClass(subagent.agent_type)}`}
              >
                {subagent.agent_type ?? 'agent'}
              </span>
              <span className="font-mono text-muted-foreground text-xs">
                {subagent.agent_id.slice(0, 12)}…
              </span>
            </div>
            <div id={headerId} className="truncate text-sm text-foreground">
              {subagent.description ?? 'no description'}
            </div>
            <div className="mt-1 font-mono text-[11px] text-muted-foreground">
              {subagent.event_count} events ·{' '}
              {fmtDuration(subagent.duration_ms)} ·{' '}
              {fmtTokens(subagent.total_tokens)} tokens
              {subagent.parent_tool_use_id && (
                <>
                  {' '}
                  · parent tool_use{' '}
                  <code className="text-muted-foreground">
                    {subagent.parent_tool_use_id.slice(0, 16)}…
                  </code>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-muted-foreground transition-colors hover:text-foreground"
            title="Close (Esc)"
          >
            <X size={18} />
          </button>
        </div>
        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {isLoading && (
            <div className="font-mono text-sm text-muted-foreground">
              Loading subagent's events…
            </div>
          )}
          {isError && (
            <div className="rounded border border-status-red/30 bg-status-red/5 px-3 py-2 font-mono text-status-red text-xs">
              Failed to load events:{' '}
              {error instanceof Error ? error.message : String(error)}
            </div>
          )}
          {data && data.events.length === 0 && (
            <div className="font-mono text-sm text-muted-foreground">
              No events.
            </div>
          )}
          {data && data.events.length > 0 && (
            <div className="space-y-3">
              {data.total > data.events.length && (
                <div className="rounded border border-status-amber/30 bg-status-amber/10 px-3 py-2 font-mono text-status-amber text-xs">
                  Showing {data.events.length} of {data.total} events (API max
                  reached).
                </div>
              )}
              {data.events.map((ev) => (
                <EventCard
                  key={`${ev.event_index}-${ev.uuid ?? ''}`}
                  event={ev}
                  tiers={tiers}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────────

function LiveIndicator({
  state,
}: {
  state: 'connecting' | 'live' | 'idle' | 'off'
}) {
  const styles = {
    connecting: {
      dot: 'bg-status-amber',
      label: 'connecting',
      animate: 'animate-pulse',
    },
    live: { dot: 'bg-status-green', label: 'live', animate: 'animate-pulse' },
    idle: { dot: 'bg-muted-foreground', label: 'idle', animate: '' },
    off: { dot: 'bg-muted-foreground/40', label: 'off', animate: '' },
  } as const
  const { dot, label, animate } = styles[state]
  return (
    <span
      className="flex items-center gap-1.5 text-muted-foreground"
      title={`SSE: ${state}`}
    >
      <span
        className={`inline-block h-1.5 w-1.5 rounded-full ${dot} ${animate}`}
      />
      <span>{label}</span>
    </span>
  )
}

// ─── Title rename + tag picker (issue #113 Phase 2) ────────────────────────

function EditableTitle({
  sessionId,
  title,
  userTitle,
}: {
  sessionId: string
  title: string | null
  userTitle: string | null
}) {
  const resolved = userTitle ?? title ?? `session:${sessionId.slice(0, 8)}`
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(userTitle ?? title ?? '')
  const renameMutation = useRenameSession()

  // Auto-open the editor when the command palette navigates here with
  // `#rename`. Watches the hash directly because TanStack Router's hash
  // changes don't always trigger a route remount.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const checkHash = () => {
      if (window.location.hash === '#rename') {
        setEditing(true)
        history.replaceState(null, '', window.location.pathname)
      }
    }
    checkHash()
    window.addEventListener('hashchange', checkHash)
    return () => window.removeEventListener('hashchange', checkHash)
  }, [])

  // Re-seed the draft when the underlying title changes (e.g. the live
  // stream updates `title` from JSONL). Otherwise opening the editor would
  // show a stale value.
  const initialRef = useRef(`${userTitle ?? ''}|${title ?? ''}`)
  if (!editing) {
    const next = `${userTitle ?? ''}|${title ?? ''}`
    if (initialRef.current !== next) {
      initialRef.current = next
      setDraft(userTitle ?? title ?? '')
    }
  }

  const commit = (value: string | null) => {
    renameMutation.mutate(
      { sessionId, userTitle: value },
      { onSettled: () => setEditing(false) },
    )
  }

  // Focus the input on entering edit mode without using autoFocus (a11y rule
  // — autoFocus can disorient screen readers when applied unconditionally).
  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (editing && inputRef.current) inputRef.current.focus()
  }, [editing])

  if (!editing) {
    return (
      <div className="group flex items-center gap-2">
        <h1
          className="truncate font-semibold text-foreground text-lg"
          title={resolved}
        >
          {resolved}
        </h1>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
          title="Rename session"
        >
          <Pencil size={12} />
        </button>
        {userTitle && (
          <button
            type="button"
            onClick={() => commit(null)}
            className="rounded px-2 py-0.5 font-mono text-muted-foreground text-xs opacity-0 transition-opacity hover:text-status-red group-hover:opacity-100"
            title="Revert to the auto-generated title"
          >
            revert
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(draft.trim() || null)
          else if (e.key === 'Escape') setEditing(false)
        }}
        className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-foreground text-lg outline-none focus:border-primary"
        placeholder={title ?? 'Title'}
      />
      <button
        type="button"
        onClick={() => commit(draft.trim() || null)}
        disabled={renameMutation.isPending}
        className="rounded p-1 text-status-green hover:bg-status-green/10 disabled:opacity-50"
        title="Save"
      >
        <Check size={14} />
      </button>
      <button
        type="button"
        onClick={() => setEditing(false)}
        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Cancel"
      >
        <X size={14} />
      </button>
    </div>
  )
}

function TagRow({ sessionId, tags }: { sessionId: string; tags: Tag[] }) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const { data: tagsData } = useTags()
  const detachMutation = useDetachTag()
  const attachMutation = useAttachTag()
  const createMutation = useCreateTag()
  const [newName, setNewName] = useState('')

  // Mirror of EditableTitle's hash handling — `#tags` from the command
  // palette pops the picker open.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const checkHash = () => {
      if (window.location.hash === '#tags') {
        setPickerOpen(true)
        history.replaceState(null, '', window.location.pathname)
      }
    }
    checkHash()
    window.addEventListener('hashchange', checkHash)
    return () => window.removeEventListener('hashchange', checkHash)
  }, [])

  const allTags = tagsData?.tags ?? []
  const attachedSlugs = new Set(tags.map((t) => t.slug))

  const attach = (tagId: string) => attachMutation.mutate({ sessionId, tagId })
  const detach = (tagId: string) => detachMutation.mutate({ sessionId, tagId })

  const createAndAttach = () => {
    const name = newName.trim()
    if (!name) return
    createMutation.mutate(name, {
      onSuccess: (tag) => {
        setNewName('')
        // POST returns the existing tag on slug collision (idempotent), so
        // attaching here is correct even when the create was a no-op.
        attachMutation.mutate({ sessionId, tagId: tag.tag_id })
      },
    })
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      {tags.map((t) => (
        <button
          type="button"
          key={t.tag_id}
          onClick={() => detach(t.tag_id)}
          className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-primary text-xs transition-colors hover:bg-status-red/10 hover:text-status-red"
          title={`Detach "${t.name}"`}
        >
          {t.name}
          <X size={10} />
        </button>
      ))}
      <details
        className="relative"
        open={pickerOpen}
        onToggle={(e) => setPickerOpen((e.target as HTMLDetailsElement).open)}
      >
        <summary className="flex cursor-pointer list-none items-center gap-1 rounded-full border border-border border-dashed px-2 py-0.5 font-mono text-muted-foreground text-xs hover:border-primary hover:text-foreground">
          <Plus size={10} />
          Add tag
        </summary>
        <div className="absolute z-10 mt-1 max-h-72 w-64 overflow-y-auto rounded-lg border border-border bg-popover p-2 shadow-lg">
          <div className="mb-2 flex items-center gap-1">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') createAndAttach()
              }}
              placeholder="New tag…"
              className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-foreground text-xs outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={createAndAttach}
              disabled={!newName.trim() || createMutation.isPending}
              className="rounded bg-primary px-2 py-1 font-mono text-primary-foreground text-xs disabled:opacity-50"
            >
              Add
            </button>
          </div>
          {allTags.length === 0 ? (
            <div className="px-2 py-1 text-muted-foreground text-xs">
              No tags yet — create one above.
            </div>
          ) : (
            allTags.map((t) => {
              const attached = attachedSlugs.has(t.slug)
              return (
                <button
                  type="button"
                  key={t.tag_id}
                  onClick={() =>
                    attached ? detach(t.tag_id) : attach(t.tag_id)
                  }
                  className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-xs transition-colors hover:bg-muted ${attached ? 'text-primary' : 'text-muted-foreground'}`}
                >
                  <span
                    className={`flex h-3 w-3 shrink-0 items-center justify-center rounded border ${attached ? 'border-primary bg-primary/20' : 'border-border'}`}
                  >
                    {attached && (
                      <span className="h-1.5 w-1.5 rounded-sm bg-primary" />
                    )}
                  </span>
                  <span className="truncate">{t.name}</span>
                </button>
              )
            })
          )}
        </div>
      </details>
    </div>
  )
}

function SessionHeader({
  sessionId,
  cwd,
  eventCount,
  firstEventTs,
  lastEventTs,
  liveState,
  onPickAnother,
  pickerOpen,
  recentSessions,
  onPick,
  title,
  userTitle,
  tags,
}: {
  sessionId: string
  cwd: string | null
  eventCount?: number
  firstEventTs?: string
  lastEventTs?: string
  liveState: 'connecting' | 'live' | 'idle' | 'off'
  onPickAnother: () => void
  pickerOpen: boolean
  recentSessions: Array<{
    session_id: string
    cwd: string | null
    started_at: string | null
    total_tokens: number
  }>
  onPick: (sid: string) => void
  title: string | null
  userTitle: string | null
  tags: Tag[]
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 font-mono text-muted-foreground text-xs">
            <span className="kicker">Session</span>
            <button
              type="button"
              onClick={onPickAnother}
              className="flex items-center gap-1 rounded bg-muted px-2 py-0.5 transition-colors hover:bg-border"
            >
              {sessionId.slice(0, 8)}…
              <ChevronDown
                size={12}
                className={
                  pickerOpen
                    ? 'rotate-180 transition-transform'
                    : 'transition-transform'
                }
              />
            </button>
          </div>
          <EditableTitle
            sessionId={sessionId}
            title={title}
            userTitle={userTitle}
          />
          <div
            className="mt-1 truncate font-mono text-muted-foreground text-xs"
            title={cwd ?? ''}
          >
            {cwd ? (
              shortenCwd(cwd)
            ) : (
              <span className="text-muted-foreground">cwd unknown</span>
            )}
          </div>
          <TagRow sessionId={sessionId} tags={tags} />
        </div>
        <div className="flex shrink-0 items-center gap-4 font-mono text-muted-foreground text-xs">
          <LiveIndicator state={liveState} />
          {eventCount != null && (
            <span>{eventCount.toLocaleString()} events</span>
          )}
          {firstEventTs && lastEventTs && (
            <span title={`${firstEventTs} → ${lastEventTs}`}>
              {relTime(firstEventTs)} → {relTime(lastEventTs)}
            </span>
          )}
        </div>
      </div>

      {pickerOpen && (
        <div className="mt-3 border-border border-t pt-3">
          <div className="mb-2 font-mono text-muted-foreground text-xs">
            Recent sessions
          </div>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {recentSessions.length === 0 && (
              <div className="text-muted-foreground text-xs">Loading…</div>
            )}
            {recentSessions.map((s) => (
              <button
                type="button"
                key={s.session_id}
                onClick={() => onPick(s.session_id)}
                className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left font-mono text-xs transition-colors hover:bg-muted"
              >
                <span className="shrink-0 text-muted-foreground">
                  {s.session_id.slice(0, 8)}
                </span>
                <span className="flex-1 truncate text-muted-foreground">
                  {shortenCwd(s.cwd)}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {relTime(s.started_at)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Timeline (counts mode) ────────────────────────────────────────────────

type TimelineMode = 'counts' | 'tokens' | 'lanes'

interface BucketRow {
  bucket_idx: number
  bucket_label: string // "12:32"
  bucket_ms: number // start of bucket
  bucket_seconds: number // bucket size
  start_event_idx: number // first event in this bucket
  end_event_idx: number // last event in this bucket
  // counts mode stacks
  text: number
  tool_use: number
  errors: number
  side: number // attachments, file-history, etc.
  // tokens mode stacks (sums across the bucket)
  in_tokens: number
  out_tokens: number
  cache_create: number
  cache_read: number
}

function pickBucketSeconds(spanMs: number): number {
  const fiveMin = 5 * 60_000
  const oneHour = 60 * 60_000
  if (spanMs <= fiveMin) return 5
  if (spanMs <= oneHour) return 30
  if (spanMs <= 24 * oneHour) return 5 * 60
  return 30 * 60
}

function fmtBucketLabel(ms: number, bucketSec: number): string {
  const d = new Date(ms)
  if (bucketSec < 60) {
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`
  }
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
}

const SIDE_TYPES = new Set([
  'attachment',
  'custom-title',
  'last-prompt',
  'permission-mode',
  'pr-link',
  'queue-operation',
  'file-history-snapshot',
])

function classifyEvent(
  ev: SessionEvent,
): 'text' | 'tool_use' | 'errors' | 'side' | null {
  if (SIDE_TYPES.has(ev.type)) return 'side'

  const content = ev.message?.content
  if (Array.isArray(content)) {
    for (const block of content as Array<Record<string, unknown>>) {
      if (block.type === 'tool_use') return 'tool_use'
      if (block.type === 'tool_result' && block.is_error === true)
        return 'errors'
    }
    // Has only text/thinking blocks
    return 'text'
  }
  if (typeof content === 'string' && content.length > 0) return 'text'

  // system / unknown
  return null
}

function bucketEvents(events: SessionEvent[]): {
  rows: BucketRow[]
  bucketSec: number
} {
  if (events.length === 0) return { rows: [], bucketSec: 60 }
  const firstTs = events[0].ts_ms ?? 0
  const lastTs = events[events.length - 1].ts_ms ?? firstTs
  const span = Math.max(lastTs - firstTs, 60_000)
  const bucketSec = pickBucketSeconds(span)
  const bucketMs = bucketSec * 1000

  const map = new Map<number, BucketRow>()
  for (const ev of events) {
    if (ev.ts_ms == null) continue
    const idx = Math.floor((ev.ts_ms - firstTs) / bucketMs)
    let row = map.get(idx)
    if (!row) {
      const startMs = firstTs + idx * bucketMs
      row = {
        bucket_idx: idx,
        bucket_label: fmtBucketLabel(startMs, bucketSec),
        bucket_ms: startMs,
        bucket_seconds: bucketSec,
        start_event_idx: ev.event_index,
        end_event_idx: ev.event_index,
        text: 0,
        tool_use: 0,
        errors: 0,
        side: 0,
        in_tokens: 0,
        out_tokens: 0,
        cache_create: 0,
        cache_read: 0,
      }
      map.set(idx, row)
    }
    row.end_event_idx = ev.event_index
    const cat = classifyEvent(ev)
    if (cat) row[cat]++
    const u = ev.message?.usage
    if (u) {
      row.in_tokens += u.input_tokens ?? 0
      row.out_tokens += u.output_tokens ?? 0
      row.cache_create += u.cache_creation_input_tokens ?? 0
      row.cache_read += u.cache_read_input_tokens ?? 0
    }
  }

  return {
    rows: [...map.values()].sort((a, b) => a.bucket_idx - b.bucket_idx),
    bucketSec,
  }
}

function Timeline({
  sessionId,
  events,
  brushRange,
  onBrushChange,
  mode,
  onModeChange,
  onOpenAgent,
}: {
  sessionId: string
  events: SessionEvent[]
  brushRange: { start: number; end: number } | null
  onBrushChange: (r: { start: number; end: number } | null) => void
  mode: TimelineMode
  onModeChange: (m: TimelineMode) => void
  onOpenAgent: (agentId: string | null) => void
}) {
  const { rows, bucketSec } = useMemo(() => bucketEvents(events), [events])
  const brushedTimeRange = useMemo(() => {
    if (!brushRange || events.length === 0) return null
    const startEv = events[brushRange.start]
    const endEv = events[brushRange.end]
    const startMs = startEv?.ts_ms
    const endMs = endEv?.ts_ms
    if (startMs == null || endMs == null) return null
    return { start_ms: startMs, end_ms: endMs }
  }, [brushRange, events])
  // Debounce brush change → conversation re-render only after the user stops
  // moving the handles for DEBOUNCE_MS. Without this, dragging across a long
  // session triggers a re-filter + markdown re-render on every drag pixel.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  if (rows.length < 2) return null // not enough data to bucket usefully

  function handleBrush(args: { startIndex?: number; endIndex?: number }) {
    if (args.startIndex == null || args.endIndex == null) return
    const startIdx = args.startIndex
    const endIdx = args.endIndex

    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      if (startIdx === 0 && endIdx === rows.length - 1) {
        onBrushChange(null)
        return
      }
      const startEvent = rows[startIdx].start_event_idx
      const endEvent = rows[endIdx].end_event_idx
      onBrushChange({ start: startEvent, end: endEvent })
    }, 180)
  }

  // Map current brushRange (event-idx) back to bucket-idx for Brush startIndex/endIndex props
  let brushStartIdx = 0
  let brushEndIdx = rows.length - 1
  if (brushRange) {
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].end_event_idx >= brushRange.start) {
        brushStartIdx = i
        break
      }
    }
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].start_event_idx <= brushRange.end) {
        brushEndIdx = i
        break
      }
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-border bg-card p-3">
      <div className="mb-2 flex items-center justify-between px-1 font-mono text-muted-foreground text-xs">
        <div className="flex items-center gap-3">
          <span>
            Timeline · {rows.length} buckets · {bucketSec}s each
          </span>
          <div className="flex items-center rounded bg-muted p-0.5">
            {(['counts', 'tokens', 'lanes'] as const).map((m) => (
              <button
                type="button"
                key={m}
                onClick={() => onModeChange(m)}
                className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                  mode === m
                    ? 'bg-primary/20 text-primary'
                    : 'text-muted-foreground hover:text-muted-foreground'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <span>
          {mode === 'lanes'
            ? 'click an agent lane label to open its drawer'
            : 'drag handles to scope · drag middle to pan · use [reset] below'}
        </span>
      </div>
      {mode === 'lanes' ? (
        <SessionTimelineChart
          sessionId={sessionId}
          brushedRange={brushedTimeRange}
          onSelectAgent={(agentId) => onOpenAgent(agentId)}
        />
      ) : (
        <div style={{ width: '100%', height: 200 }}>
          <ChartContainer
            config={SESSION_TIMELINE_CHART_CONFIG}
            className="h-full w-full"
          >
            <BarChart
              data={rows}
              margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
            >
              <XAxis
                dataKey="bucket_label"
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={40}
              />
              <YAxis
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={28}
              />
              <ChartTooltip
                content={<ChartTooltipContent />}
                cursor={{ fill: 'rgba(77,124,255,0.08)' }}
              />
              {mode === 'counts' ? (
                <>
                  <Bar dataKey="text" stackId="a" fill="var(--primary)" />
                  <Bar dataKey="tool_use" stackId="a" fill="var(--secondary)" />
                  <Bar
                    dataKey="errors"
                    stackId="a"
                    fill="var(--color-status-red)"
                  />
                  <Bar dataKey="side" stackId="a" fill="var(--muted)" />
                </>
              ) : (
                <>
                  <Bar dataKey="in_tokens" stackId="a" fill="var(--primary)" />
                  <Bar
                    dataKey="out_tokens"
                    stackId="a"
                    fill="var(--color-status-green)"
                  />
                  <Bar
                    dataKey="cache_create"
                    stackId="a"
                    fill="var(--color-status-amber)"
                  />
                  <Bar dataKey="cache_read" stackId="a" fill="var(--accent)" />
                </>
              )}
              <Brush
                dataKey="bucket_label"
                height={40}
                stroke="var(--primary)"
                strokeWidth={2}
                fill="var(--card)"
                travellerWidth={16}
                gap={1}
                startIndex={brushStartIdx}
                endIndex={brushEndIdx}
                onChange={handleBrush}
                tickFormatter={() => ''}
              />
            </BarChart>
          </ChartContainer>
        </div>
      )}
      {mode !== 'lanes' && (
        <div className="flex items-center gap-3 px-1 pt-2 font-mono text-muted-foreground text-xs">
          {mode === 'counts' ? (
            <>
              <LegendDot color="var(--primary)" label="text" />
              <LegendDot color="var(--secondary)" label="tool_use" />
              <LegendDot color="var(--color-status-red)" label="errors" />
              <LegendDot color="var(--muted-foreground)" label="side-channel" />
            </>
          ) : (
            <>
              <LegendDot color="var(--primary)" label="input" />
              <LegendDot color="var(--color-status-green)" label="output" />
              <LegendDot
                color="var(--color-status-amber)"
                label="cache create"
              />
              <LegendDot color="var(--accent)" label="cache read" />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="inline-block h-2 w-2 rounded-sm"
        style={{ background: color }}
      />
      <span>{label}</span>
    </span>
  )
}

// ─── Window summary chip ───────────────────────────────────────────────────

function WindowSummary({
  events,
  brushRange,
  onClear,
  sessionId,
}: {
  events: SessionEvent[]
  brushRange: { start: number; end: number } | null
  onClear: () => void
  sessionId: string
}) {
  const slice = brushRange
    ? events.slice(brushRange.start, brushRange.end + 1)
    : events

  // Aggregate token + tool counts in the window
  let inputTokens = 0
  let outputTokens = 0
  let toolCalls = 0
  let errors = 0
  let firstTs: string | undefined
  let lastTs: string | undefined

  for (const ev of slice) {
    if (!firstTs && ev.timestamp) firstTs = ev.timestamp
    if (ev.timestamp) lastTs = ev.timestamp
    const u = ev.message?.usage
    if (u) {
      inputTokens += u.input_tokens ?? 0
      outputTokens += u.output_tokens ?? 0
    }
    const content = ev.message?.content
    if (Array.isArray(content)) {
      for (const block of content as Array<Record<string, unknown>>) {
        if (block.type === 'tool_use') toolCalls++
        if (block.type === 'tool_result' && block.is_error === true) errors++
      }
    }
  }

  const durationMs =
    firstTs && lastTs
      ? new Date(lastTs).getTime() - new Date(firstTs).getTime()
      : 0
  let durationStr: string
  if (durationMs < 60_000) {
    durationStr = `${Math.round(durationMs / 1000)}s`
  } else if (durationMs < 3600_000) {
    durationStr = `${(durationMs / 60_000).toFixed(1)}m`
  } else {
    durationStr = `${(durationMs / 3600_000).toFixed(1)}h`
  }

  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2 font-mono text-xs">
      <div className="flex items-center gap-4 text-muted-foreground">
        <span className={brushRange ? 'text-primary' : 'text-muted-foreground'}>
          {brushRange ? 'Selected' : 'Full session'}
        </span>
        {firstTs && lastTs && (
          <span className="text-muted-foreground">
            {new Date(firstTs).toLocaleTimeString()} →{' '}
            {new Date(lastTs).toLocaleTimeString()} ({durationStr})
          </span>
        )}
        <span>{slice.length.toLocaleString()} events</span>
        <span>{toolCalls} tools</span>
        {errors > 0 && <span className="text-status-red">{errors} errors</span>}
        {inputTokens + outputTokens > 0 && (
          <span>
            {inputTokens.toLocaleString()}↑ {outputTokens.toLocaleString()}↓
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => exportMarkdown(slice, sessionId, brushRange)}
          className="text-muted-foreground transition-colors hover:text-primary"
          title="Download conversation as markdown"
        >
          export .md
        </button>
        <button
          type="button"
          onClick={() => exportJson(slice, sessionId, brushRange)}
          className="text-muted-foreground transition-colors hover:text-primary"
          title="Download raw events as JSON"
        >
          export .json
        </button>
        {brushRange && (
          <button
            type="button"
            onClick={onClear}
            className="text-muted-foreground transition-colors hover:text-primary"
          >
            reset to full
          </button>
        )}
      </div>
    </div>
  )
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function exportJson(
  events: SessionEvent[],
  sessionId: string,
  brushRange: { start: number; end: number } | null,
) {
  const payload = {
    session_id: sessionId,
    exported_at: new Date().toISOString(),
    range: brushRange,
    event_count: events.length,
    events,
  }
  const suffix = brushRange ? `_${brushRange.start}-${brushRange.end}` : '_full'
  downloadFile(
    `session-${sessionId.slice(0, 8)}${suffix}.json`,
    JSON.stringify(payload, null, 2),
    'application/json',
  )
}

function exportMarkdown(
  events: SessionEvent[],
  sessionId: string,
  brushRange: { start: number; end: number } | null,
) {
  const lines: string[] = []
  const first = events[0]?.timestamp
  const last = events[events.length - 1]?.timestamp
  lines.push(`# Session ${sessionId}`)
  if (brushRange)
    lines.push(
      `**Brushed window:** events ${brushRange.start}–${brushRange.end}`,
    )
  if (first && last) lines.push(`**${first} → ${last}**`)
  lines.push('')
  lines.push('---')
  lines.push('')

  for (const ev of events) {
    if (SIDE_TYPES.has(ev.type)) continue // skip noise
    const ts = ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : '?'
    const role = ev.message?.role ?? ev.type
    let heading: string
    if (role === 'user') {
      heading = '**You**'
    } else if (role === 'assistant') {
      heading = '**Claude**'
    } else {
      heading = `**${role}**`
    }
    const u = ev.message?.usage
    const usage = u ? ` · ${u.input_tokens ?? 0}↑ ${u.output_tokens ?? 0}↓` : ''
    lines.push(`${heading} · ${ts}${usage}`)
    lines.push('')

    const content = ev.message?.content
    if (typeof content === 'string') {
      lines.push(content)
      lines.push('')
    } else if (Array.isArray(content)) {
      for (const block of content as Array<Record<string, unknown>>) {
        const t = block.type as string
        if (t === 'text') {
          lines.push((block.text as string) ?? '')
          lines.push('')
        } else if (t === 'thinking') {
          lines.push(
            `> _[thinking, ${((block.thinking as string) ?? '').length} chars elided]_`,
          )
          lines.push('')
        } else if (t === 'tool_use') {
          lines.push(`**Tool: ${block.name}**`)
          lines.push('```json')
          lines.push(JSON.stringify(block.input ?? {}, null, 2))
          lines.push('```')
          lines.push('')
        } else if (t === 'tool_result') {
          const isErr = block.is_error === true
          const c = block.content
          let text: string
          if (typeof c === 'string') {
            text = c
          } else if (Array.isArray(c)) {
            text = (c as Array<{ text?: string }>)
              .map((x) => x.text ?? JSON.stringify(x))
              .join('\n')
          } else {
            text = JSON.stringify(c)
          }
          lines.push(`**${isErr ? 'Tool result (error)' : 'Tool result'}**`)
          lines.push('```')
          lines.push(text.slice(0, 4000)) // cap to keep export sane
          if (text.length > 4000) lines.push('…[truncated]')
          lines.push('```')
          lines.push('')
        }
      }
    }
    lines.push('---')
    lines.push('')
  }

  const suffix = brushRange ? `_${brushRange.start}-${brushRange.end}` : '_full'
  downloadFile(
    `session-${sessionId.slice(0, 8)}${suffix}.md`,
    lines.join('\n'),
    'text/markdown',
  )
}

/**
 * Compute token-cost percentiles across the session so we can color-tier
 * per-turn badges. Done once per events change.
 */
function computeTokenTiers(events: SessionEvent[]): {
  p50: number
  p75: number
  p95: number
} {
  const costs: number[] = []
  for (const ev of events) {
    const u = ev.message?.usage
    if (!u) continue
    // Approximate "billable" cost — input + output + cache_create. cache_read is 10% in pricing.
    const cost =
      (u.input_tokens ?? 0) +
      (u.output_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0)
    if (cost > 0) costs.push(cost)
  }
  if (costs.length === 0) return { p50: 0, p75: 0, p95: 0 }
  costs.sort((a, b) => a - b)
  const pick = (q: number) =>
    costs[Math.min(costs.length - 1, Math.floor(costs.length * q))]
  return { p50: pick(0.5), p75: pick(0.75), p95: pick(0.95) }
}

const TokenTiersContext = useMemo as never // satisfy lint until we use createContext

function ConversationPane({ events }: { events: SessionEvent[] }) {
  // Stabilize tiers reference (see prior comment).
  const tiersRef = useRef({ p50: 0, p75: 0, p95: 0 })
  const tiers = useMemo(() => {
    const fresh = computeTokenTiers(events)
    const prev = tiersRef.current
    if (
      fresh.p50 === prev.p50 &&
      fresh.p75 === prev.p75 &&
      fresh.p95 === prev.p95
    ) {
      return prev
    }
    tiersRef.current = fresh
    return fresh
  }, [events])
  const containerRef = useRef<HTMLDivElement | null>(null)

  const virtualizer = useWindowVirtualizer({
    count: events.length,
    estimateSize: () => 100,
    // Lower overscan now that MarkdownText is itself viewport-gated; cards in
    // overscan render only their plain-text fallback, so we can afford fewer.
    overscan: 3,
    scrollMargin: containerRef.current?.offsetTop ?? 0,
  })

  // ─── Auto-follow on new events ─────────────────────────────────────────
  // Pattern: if user is "near the bottom" when a new event lands, scroll to
  // keep them following. If they've scrolled up to read, accumulate an unseen
  // counter that surfaces as a click-to-jump pill.
  const NEAR_BOTTOM_PX = 120
  const isAtBottomRef = useRef(true)
  const prevLenRef = useRef(events.length)
  const [unseenCount, setUnseenCount] = useState(0)

  useEffect(() => {
    function onScroll() {
      const remaining =
        document.documentElement.scrollHeight -
        (window.scrollY + window.innerHeight)
      const atBottom = remaining < NEAR_BOTTOM_PX
      isAtBottomRef.current = atBottom
      if (atBottom && unseenCount > 0) setUnseenCount(0)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll() // initial
    return () => window.removeEventListener('scroll', onScroll)
  }, [unseenCount])

  // React to events array growing (SSE-appended events specifically).
  // Compare length deltas, not equality of arrays — virtualizer recompute is fine.
  useEffect(() => {
    const prev = prevLenRef.current
    const next = events.length
    if (next > prev && prev > 0) {
      const delta = next - prev
      if (isAtBottomRef.current) {
        // Defer to next frame so the new item has been measured before scroll
        requestAnimationFrame(() => {
          virtualizer.scrollToIndex(next - 1, {
            align: 'end',
            behavior: 'auto',
          })
        })
      } else {
        setUnseenCount((c) => c + delta)
      }
    }
    prevLenRef.current = next
  }, [events.length, virtualizer])

  function scrollToBottom() {
    virtualizer.scrollToIndex(events.length - 1, {
      align: 'end',
      behavior: 'smooth',
    })
    setUnseenCount(0)
  }

  const items = virtualizer.getVirtualItems()

  return (
    <>
      <div
        ref={containerRef}
        className="relative mt-4"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((virtualItem) => {
          const ev = events[virtualItem.index]
          return (
            <div
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${virtualItem.start - virtualizer.options.scrollMargin}px)`,
                paddingBottom: 12,
              }}
            >
              <EventCard event={ev} tiers={tiers} />
            </div>
          )
        })}
      </div>
      {unseenCount > 0 && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="fixed right-6 bottom-6 z-30 flex items-center gap-2 rounded-full bg-primary/90 px-3 py-2 font-mono text-white text-xs shadow-lg transition-colors hover:bg-primary"
          title="Scroll to latest events"
        >
          <span>
            ↓ {unseenCount} new {unseenCount === 1 ? 'event' : 'events'}
          </span>
        </button>
      )}
    </>
  )
}

// suppress the unused-context placeholder
void TokenTiersContext

const ROLE_STYLES: Record<string, string> = {
  user: 'border-primary/30 bg-primary/5',
  assistant: 'border-border bg-card',
  system: 'border-muted-foreground/20 bg-muted text-muted-foreground',
}

const EventCard = memo(function EventCard({
  event,
  tiers,
}: {
  event: SessionEvent
  tiers: { p50: number; p75: number; p95: number }
}) {
  // Side-channel events: render as faint chrome rows
  if (
    event.type === 'attachment' ||
    event.type === 'custom-title' ||
    event.type === 'last-prompt' ||
    event.type === 'permission-mode' ||
    event.type === 'pr-link' ||
    event.type === 'queue-operation' ||
    event.type === 'file-history-snapshot'
  ) {
    return (
      <div className="px-3 py-1.5 font-mono text-muted-foreground/70 text-xs italic">
        · {event.type} · {event.timestamp ? relTime(event.timestamp) : ''}
      </div>
    )
  }

  const role = event.message?.role ?? event.type
  const containerClass = ROLE_STYLES[role] ?? 'border-border bg-card'
  const usage = event.message?.usage

  return (
    <div className={`rounded-lg border p-3 ${containerClass}`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <div className="font-mono text-muted-foreground text-xs uppercase tracking-widest">
          {role}
        </div>
        <div className="flex items-center gap-3 font-mono text-muted-foreground text-xs">
          {usage && <UsageBadge usage={usage} tiers={tiers} />}
          <span title={event.timestamp}>
            {event.timestamp
              ? new Date(event.timestamp).toLocaleTimeString()
              : '—'}
          </span>
        </div>
      </div>
      <ContentBlocks content={event.message?.content} />
    </div>
  )
})

function UsageBadge({
  usage,
  tiers,
}: {
  usage: NonNullable<SessionEvent['message']>['usage']
  tiers: { p50: number; p75: number; p95: number }
}) {
  if (!usage) return null
  const inp = usage.input_tokens ?? 0
  const out = usage.output_tokens ?? 0
  const cr = usage.cache_read_input_tokens ?? 0
  const cc = usage.cache_creation_input_tokens ?? 0

  // Position in session distribution → tier ring
  const cost = inp + out + cc
  let ringClass = ''
  let ringTitle = ''
  if (tiers.p95 > 0 && cost >= tiers.p95) {
    ringClass = 'border border-status-red/60 bg-status-red/10'
    ringTitle = '≥ p95 of this session — expensive turn'
  } else if (tiers.p75 > 0 && cost >= tiers.p75) {
    ringClass = 'border border-status-amber/50 bg-status-amber/10'
    ringTitle = '≥ p75 of this session'
  } else if (tiers.p50 > 0 && cost >= tiers.p50) {
    ringClass = 'border border-border bg-muted'
    ringTitle = '≥ median'
  } else {
    ringClass = 'border border-transparent text-muted-foreground/70'
    ringTitle = 'below median'
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] ${ringClass}`}
      title={ringTitle}
    >
      <span>{fmtTokens(inp)}↑</span>
      <span>{fmtTokens(out)}↓</span>
      {cr > 0 && <span className="text-status-cyan">{fmtTokens(cr)}↻</span>}
    </span>
  )
}

function fmtTokens(n: number): string {
  if (n < 1000) return n.toString()
  if (n < 10_000) return `${(n / 1000).toFixed(1)}K`
  if (n < 1_000_000) return `${Math.round(n / 1000)}K`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/**
 * Hook: returns true once the ref'd element has come within rootMargin of the
 * viewport. Once true, stays true (no re-flip when scrolling away). Use to
 * gate expensive child work behind "user is about to see this."
 */
function useNearViewport(rootMargin = '200px'): {
  ref: (el: HTMLElement | null) => void
  visible: boolean
} {
  const [visible, setVisible] = useState(false)
  const elRef = useRef<HTMLElement | null>(null)
  const obsRef = useRef<IntersectionObserver | null>(null)

  const ref = (el: HTMLElement | null) => {
    if (elRef.current === el) return
    if (obsRef.current) {
      obsRef.current.disconnect()
      obsRef.current = null
    }
    elRef.current = el
    if (!el || visible) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          // Each card's setVisible runs in its own macrotask. Without the
          // setTimeout, multiple IO callbacks firing in one tick batch their
          // state updates into a single React commit, and N markdown parses
          // run back-to-back as one long task (1s+ in worst-case scrolls).
          // setTimeout(0) guarantees a yield to the browser between commits,
          // letting input handlers run and frame paints happen.
          obs.disconnect()
          obsRef.current = null
          setTimeout(() => setVisible(true), 0)
        }
      },
      { rootMargin },
    )
    obs.observe(el)
    obsRef.current = obs
  }

  return { ref, visible }
}

const MarkdownText = memo(function MarkdownText({
  children,
}: {
  children: string
}) {
  // Localhost-only dashboard with trusted content (read from your own JSONLs),
  // so we don't sanitize. If we ever expose this remotely, add rehype-sanitize.
  //
  // Lazy-render gate: until this card's wrapper enters viewport (with 200px
  // rootMargin pre-render buffer), render plain text instead of running the
  // markdown parser. Approximates the rendered card height so virtualizer
  // measurement stays accurate. Once visible, swap to full markdown and stay
  // — no re-flip on scroll-away.
  const { ref: visibilityRef, visible } = useNearViewport('200px')

  if (!visible) {
    return (
      <div
        ref={visibilityRef}
        className="whitespace-pre-wrap text-sm text-foreground leading-relaxed"
      >
        {children}
      </div>
    )
  }

  return (
    <div
      ref={visibilityRef}
      className="text-sm text-foreground leading-relaxed"
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="my-1.5">{children}</p>,
          h1: ({ children }) => (
            <h1 className="mt-3 mb-1.5 font-semibold text-base text-foreground">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 mb-1.5 font-semibold text-sm text-foreground">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2 mb-1 font-semibold text-sm text-muted-foreground">
              {children}
            </h3>
          ),
          ul: ({ children }) => (
            <ul className="my-1 ml-5 list-disc space-y-0.5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-1 ml-5 list-decimal space-y-0.5">{children}</ol>
          ),
          li: ({ children }) => <li className="text-foreground">{children}</li>,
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
            <em className="text-muted-foreground italic">{children}</em>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-border border-l-2 pl-3 text-muted-foreground italic">
              {children}
            </blockquote>
          ),
          code: ({ className, children, ...rest }) => {
            const isBlock =
              (rest as { node?: unknown }).node && /\n/.test(String(children))
            if (isBlock) {
              return (
                <code className={`block ${className ?? ''}`}>{children}</code>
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
            <td className="border border-border px-2 py-1">{children}</td>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
})

function ContentBlocks({ content }: { content: unknown }) {
  if (typeof content === 'string') {
    return <MarkdownText>{content}</MarkdownText>
  }
  if (!Array.isArray(content)) return null

  return (
    <div className="space-y-2">
      {content.map((block, i) => {
        const b = block as Record<string, unknown>
        const stableKey = `${(b.type as string) ?? 'block'}-${(b.id as string) ?? (b.tool_use_id as string) ?? i}`
        return <Block key={stableKey} block={b} />
      })}
    </div>
  )
}

const Block = memo(function Block({
  block,
}: {
  block: Record<string, unknown>
}) {
  const t = block.type as string | undefined

  if (t === 'text') {
    return <MarkdownText>{(block.text as string) ?? ''}</MarkdownText>
  }

  if (t === 'thinking') {
    const text = (block.thinking as string) ?? ''
    return (
      <details className="text-xs">
        <summary className="cursor-pointer font-mono text-muted-foreground hover:text-muted-foreground">
          ▸ thinking ({text.length.toLocaleString()} chars)
        </summary>
        <div className="mt-2 whitespace-pre-wrap border-border border-l pl-3 text-muted-foreground italic">
          {text}
        </div>
      </details>
    )
  }

  if (t === 'tool_use') {
    const name = block.name as string
    const input = block.input as Record<string, unknown> | undefined
    const inputPreview = input ? JSON.stringify(input).slice(0, 200) : ''
    return (
      <details className="rounded border border-border bg-background/50 text-xs">
        <summary className="cursor-pointer px-2 py-1 font-mono text-muted-foreground hover:text-foreground">
          🔧 {name}{' '}
          <span className="text-muted-foreground">
            {inputPreview}
            {inputPreview.length === 200 ? '…' : ''}
          </span>
        </summary>
        <pre className="overflow-x-auto px-2 py-2 text-muted-foreground">
          {JSON.stringify(input, null, 2)}
        </pre>
      </details>
    )
  }

  if (t === 'tool_result') {
    const content = block.content
    let previewStr: string
    if (typeof content === 'string') {
      previewStr = content
    } else if (Array.isArray(content)) {
      previewStr = content
        .map((c) => (c as { text?: string }).text ?? JSON.stringify(c))
        .join('\n')
    } else {
      previewStr = JSON.stringify(content)
    }
    const isError = block.is_error === true
    return (
      <details className="rounded border border-border bg-background/50 text-xs">
        <summary
          className={`cursor-pointer px-2 py-1 font-mono ${isError ? 'text-status-red' : 'text-muted-foreground'} hover:text-foreground`}
        >
          {isError ? '✗' : '↩'} tool_result{' '}
          <span className="text-muted-foreground">
            {previewStr.slice(0, 200)}
            {previewStr.length > 200 ? '…' : ''}
          </span>
        </summary>
        <pre className="overflow-x-auto whitespace-pre-wrap px-2 py-2 text-muted-foreground">
          {previewStr}
        </pre>
      </details>
    )
  }

  // Unknown block type — show shape for debug
  return (
    <div className="font-mono text-muted-foreground text-xs italic">
      [{t ?? 'unknown'} block]
    </div>
  )
})

// helper for unused import (lucide-react ExternalLink imported for future use in fork actions)
void ExternalLink
