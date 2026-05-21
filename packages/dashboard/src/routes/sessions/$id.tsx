import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Check, Pencil, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  computeTokenTiers,
  EventCard,
} from '@/components/panels/sessions/ConversationPane'
import { ContextWindowCard } from '@/components/panels/sessions/ContextWindowCard'
import { GitStatsCard } from '@/components/panels/sessions/GitStatsCard'
import { LineageCard } from '@/components/panels/sessions/LineageCard'
import { SessionDiagnostics } from '@/components/panels/sessions/SessionDiagnostics'
import {
  SessionIdentity,
  SessionPickerButton,
  SessionPickerList,
} from '@/components/panels/sessions/SessionIdentity'
import { SessionVerticalTimeline } from '@/components/panels/sessions/SessionVerticalTimeline'
import { SkillsCard } from '@/components/panels/sessions/SkillsCard'
import { SignalEvidence } from '@/components/panels/sessions/SignalEvidence'
import { StruggleCard } from '@/components/panels/sessions/StruggleCard'
import { TasksCard } from '@/components/panels/sessions/TasksCard'
import { TokenBreakdownCard } from '@/components/panels/sessions/TokenBreakdownCard'
import { ToolsCard } from '@/components/panels/sessions/ToolsCard'
import {
  useAttachTag,
  useCreateTag,
  useDetachTag,
  useLiveSessions,
  useRenameSession,
  useSessionDetails,
  useSessions,
  useTags,
} from '@/hooks/useQueries'
import { api, type Subagent, type Tag } from '@/lib/api'
import { fmtTokens, shortId } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'

export const Route = createFileRoute('/sessions/$id')({
  component: SessionDetailPage,
})

const DERIVED_TITLE_MAX_LENGTH = 80
const TITLE_MIN_SIGNAL_CHARS = 10

/**
 * Strip Claude Code's slash-command framing from a user message so the
 * derived title reflects what the operator actually typed, not the
 * `<command-name>/foo</command-name><command-args>...` envelope.
 */
function stripCommandFraming(text: string): string {
  return text
    .replace(/<command-(name|message|args)>[\s\S]*?<\/command-\1>/gu, '')
    .replace(
      /<local-command-(stdout|stderr|caveat)>[\s\S]*?<\/local-command-\1>/gu,
      '',
    )
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gu, '')
    .trim()
}

function asUserText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'text'
    ) {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string') parts.push(text)
    }
  }
  return parts.join('\n')
}

function deriveTitleFromEvents(
  events:
    | readonly { message?: { role?: string; content?: unknown } }[]
    | undefined,
): string | null {
  if (!events || events.length === 0) return null
  for (const event of events) {
    if (event.message?.role !== 'user') continue
    const raw = asUserText(event.message.content)
    const cleaned = stripCommandFraming(raw)
    if (cleaned.length < TITLE_MIN_SIGNAL_CHARS) continue
    // Single-line so the identity strip doesn't wrap awkwardly.
    const singleLine = cleaned.replace(/\s+/gu, ' ').trim()
    if (singleLine.length <= DERIVED_TITLE_MAX_LENGTH) return singleLine
    return `${singleLine.slice(0, DERIVED_TITLE_MAX_LENGTH - 1)}…`
  }
  return null
}

function SessionDetailPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [openAgent, setOpenAgent] = useState<Subagent | null>(null)

  const queryKey = useMemo(() => ['session-conversation', id], [id])
  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => api.sessionConversation(id, { limit: 5000 }),
    staleTime: 30_000,
  })

  // Heartbeat-based live signal. SSE moved to the /events sub-route so the
  // overview doesn't open a per-event stream just to render the timeline.
  const { data: liveData } = useLiveSessions()
  const liveState: 'connecting' | 'live' | 'idle' | 'off' =
    liveData?.sessions.some((session) => session.session_id === id) === true
      ? 'live'
      : 'off'

  // Recent sessions back the picker dropdown in the identity strip.
  // Going through `useSessions` instead of a hand-rolled fetch keeps the
  // response shape validated by SessionsResponseSchema upstream — the
  // earlier hand-typed `{ projects: ... }` generic disagreed with the actual
  // `{ sessions: ... }` payload and silently emptied the picker at runtime.
  const { data: recentResponse } = useSessions({ limit: '20' })
  const recentSessions = recentResponse?.sessions ?? []

  // Session metadata (title / user_title / tags) — drives the inline rename
  // and tag picker in SessionHeader. Kept separate from the conversation
  // query above so the header surfaces fresh tag/title state independent of
  // the event stream's load cycle.
  const { data: detailEnvelope } = useSessionDetails(id)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const sessionMeta = detailParsed.success
    ? detailParsed.data.session
    : undefined
  const forkedFrom = detailParsed.success ? detailParsed.data.forked_from : null
  const branches = detailParsed.success ? detailParsed.data.branches : []

  // Derive a readable title from the first user-authored prompt when the
  // session carries neither a `user_title` nor an ai-title. Beats showing
  // `session:94eee56a` as the largest text on the page. Walks until we
  // find content that's actually visible to a reader — skipping the
  // command-name / command-message / local-command-output blocks Claude
  // Code wraps slash commands in.
  const derivedTitle = useMemo(
    () => deriveTitleFromEvents(data?.events),
    [data?.events],
  )

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-screen-2xl space-y-4 px-6 py-6">
        {sessionMeta && (
          <SessionIdentity
            session={sessionMeta}
            eventCount={data?.total}
            liveState={liveState}
            titleSlot={
              <EditableTitle
                sessionId={id}
                title={sessionMeta.title}
                userTitle={sessionMeta.user_title}
                fallback={derivedTitle}
              />
            }
            tagSlot={<TagRow sessionId={id} tags={sessionMeta.tags} />}
            sessionPickerSlot={
              <SessionPickerButton
                sessionId={id}
                open={pickerOpen}
                onClick={() => setPickerOpen((current) => !current)}
              />
            }
          />
        )}

        {pickerOpen && (
          <SessionPickerList
            recentSessions={recentSessions}
            onPick={(sid) => {
              setPickerOpen(false)
              navigate({ to: '/sessions/$id', params: { id: sid } })
            }}
          />
        )}

        <LineageCard
          sessionId={id}
          startedAt={sessionMeta?.started_at ?? null}
          forkedFrom={forkedFrom}
          branches={branches}
        />

        {isLoading && (
          <div className="font-mono text-muted-foreground text-sm">
            Loading conversation…
          </div>
        )}
        {error && (
          <div className="font-mono text-status-red text-sm">
            Failed to load:{' '}
            {error instanceof Error ? error.message : String(error)}
          </div>
        )}
        {data && data.events.length === 0 && (
          <div className="font-mono text-muted-foreground text-sm">
            No events in this session — JSONL exists but has no parseable lines.
          </div>
        )}
        {data && data.events.length > 0 && (
          <>
            <SessionDiagnostics
              sessionId={id}
              events={data.events}
              costUsd={sessionMeta?.cost_usd ?? null}
            />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ContextWindowCard
                events={data.events}
                modelId={sessionMeta?.model ?? null}
              />
              <TokenBreakdownCard events={data.events} session={sessionMeta} />
            </div>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <SkillsCard sessionId={id} events={data.events} />
              <ToolsCard events={data.events} />
            </div>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-4">
              <SubagentsSection parentSessionId={id} onOpen={setOpenAgent} />
              <TasksCard events={data.events} />
              <GitStatsCard
                events={data.events}
                branch={sessionMeta?.git_branch ?? null}
              />
              <StruggleCard events={data.events} />
            </div>
            <SignalEvidence sessionId={id} />
            {/* Timeline `endedAt` is the *data-ends-here* bound for the
                rendered active region, NOT a duration formula. For a
                running interactive session `ended_at` is null indefinitely
                (post-#154), so we fall back to `last_event_ts`: that's
                where the recorded data actually stops. The duration tiles
                elsewhere keep `fmtSpan(started_at, ended_at)` so their
                `Date.now()` fallback drives the live tick — the principle
                is "where does the data end?" vs "how long has this been
                going?" and those answer to different fields. */}
            <SessionVerticalTimeline
              sessionId={id}
              events={data.events}
              startedAt={sessionMeta?.started_at ?? null}
              endedAt={
                sessionMeta?.ended_at ?? sessionMeta?.last_event_ts ?? null
              }
            />
            <div className="flex justify-end">
              <Link
                to="/sessions/$id/events"
                params={{ id }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 font-mono text-foreground text-xs transition-colors hover:border-primary/40 hover:text-primary"
                title="Open the full per-event log on its own page"
              >
                open events log
                <span aria-hidden>→</span>
              </Link>
            </div>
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
      <div className="rounded-xl border border-status-red/30 bg-status-red/5 px-4 py-3 font-mono text-status-red text-xs">
        Failed to load subagents:{' '}
        {error instanceof Error ? error.message : String(error)}
      </div>
    )

  if (isLoading) {
    return (
      <div
        id="card-agent-dispatches"
        className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
      >
        <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
          Agent dispatches
        </span>
        <p className="mt-2 font-mono text-muted-foreground text-xs">Loading…</p>
      </div>
    )
  }

  const subagents = data?.subagents ?? []
  if (subagents.length === 0) {
    // Keep the card visible even at zero — preserves the grid rhythm and
    // signals that the session genuinely didn't dispatch anyone, rather
    // than hiding the slot and shifting neighbours into its place.
    return (
      <div
        id="card-agent-dispatches"
        className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
      >
        <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
          Agent dispatches
        </span>
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No subagents dispatched.
        </p>
      </div>
    )
  }

  const totalTokens = subagents.reduce((s, sa) => s + sa.total_tokens, 0)

  return (
    <div
      id="card-agent-dispatches"
      className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
    >
      <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
        Agent dispatches
      </span>
      <div className="mt-2 font-mono text-muted-foreground text-xs">
        {subagents.length} dispatched · {fmtTokens(totalTokens)} tokens
      </div>
      <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
        {subagents.map((sa) => (
          <button
            type="button"
            key={sa.agent_id}
            onClick={() => onOpen(sa)}
            className="group block w-full rounded-lg border border-border bg-background/40 p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted"
          >
            <div className="mb-1 flex items-start justify-between gap-2">
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-xs ${agentTypeClass(sa.agent_type)}`}
              >
                {sa.agent_type ?? 'agent'}
              </span>
              <span className="font-mono text-muted-foreground text-xs group-hover:text-muted-foreground">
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
            <div className="mt-1.5 font-mono text-xs text-muted-foreground">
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
                className={`rounded border px-1.5 py-0.5 font-mono text-xs ${agentTypeClass(subagent.agent_type)}`}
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
            <div className="mt-1 font-mono text-xs text-muted-foreground">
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

// ─── Title rename + tag picker (issue #113 Phase 2) ────────────────────────

function EditableTitle({
  sessionId,
  title,
  userTitle,
  fallback,
}: {
  sessionId: string
  title: string | null
  userTitle: string | null
  /**
   * Used when neither user_title nor ai-title is set. Route derives this
   * from the first meaningful user message so the most prominent text on
   * the page is something the operator recognises, not a hash slug.
   */
  fallback?: string | null
}) {
  const resolved =
    userTitle ?? title ?? fallback ?? `session:${shortId(sessionId)}`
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
  const attachedSlugs = new Set(tags.map((tag) => tag.slug))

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
      {tags.map((tag) => (
        <button
          type="button"
          key={tag.tag_id}
          onClick={() => detach(tag.tag_id)}
          className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-primary text-xs transition-colors hover:bg-status-red/10 hover:text-status-red"
          title={`Detach "${tag.name}"`}
        >
          {tag.name}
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
            allTags.map((tag) => {
              const attached = attachedSlugs.has(tag.slug)
              return (
                <button
                  type="button"
                  key={tag.tag_id}
                  onClick={() =>
                    attached ? detach(tag.tag_id) : attach(tag.tag_id)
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
                  <span className="truncate">{tag.name}</span>
                </button>
              )
            })
          )}
        </div>
      </details>
    </div>
  )
}
