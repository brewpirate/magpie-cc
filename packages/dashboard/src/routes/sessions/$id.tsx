import { errorMessage } from '@magpie/core'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Check, Pencil, Plus, X } from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { type ManifestSection, sectionMoveProps } from '@/lib/section-move'
import { ConversationLoadStates } from '@/components/panels/sessions/ConversationLoadStates'
import {
  computeTokenTiers,
  EventCard,
} from '@/components/panels/sessions/ConversationPane'
import { CredentialTimelineStrip } from '@/components/panels/sessions/CredentialTimelineStrip'
import { SessionDiagnostics } from '@/components/panels/sessions/SessionDiagnostics'
import { SessionIdentity } from '@/components/panels/sessions/SessionIdentity'
import { SignalEvidence } from '@/components/panels/sessions/SignalEvidence'
import {
  useAttachTag,
  useCreateTag,
  useDetachTag,
  useLiveSessions,
  useRenameSession,
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
  useSessionDetails,
  useSessionSubagents,
  useSubagentConversation,
  useTags,
} from '@/hooks/useQueries'
import { useManifestState } from '@/hooks/useManifestState'
import type { Subagent, Tag } from '@/lib/api'
import { textBlocksOf } from '@/lib/conversation-blocks'
import { fmtTokens, shortId } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'

/**
 * Default per-section layouts for the `/sessions/$id` detail grids (#338 —
 * the first entity-scoped route conversion). Each section is a
 * {@link RegistryCardGrid} that looks its ids up in `CARD_REGISTRY`; the
 * manifest only carries the ids in order, since each card's column/row span
 * comes from its own MagpieCard declaration. Seeded (not empty) so a
 * first-time visitor sees the full detail page in its prior shape;
 * {@link useManifestState} merges in any card later appended here and persists
 * the user's own resize / hide / reorder edits over the top, per section.
 *
 * Kept as four separate sections (not one grid) because inline non-card
 * panels — the diagnostics strip, the subagents dispatch section, the signal
 * evidence — interleave between them and have their own fetch lifecycles;
 * collapsing to a single grid would move those panels out of their deliberate
 * positions. Cross-section card moves are therefore a follow-up.
 */
/** Context section: the context-window pie and the token-cost breakdown. */
const SESSION_CONTEXT_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'session-context-window' },
  { id: 'session-token-breakdown' },
]
/** Activity section: skills invoked and tools called during the session. */
const SESSION_ACTIVITY_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'session-skills' },
  { id: 'session-tools' },
]
/** Status section: the task ledger, git activity, and the struggle score. */
const SESSION_STATUS_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'session-tasks' },
  { id: 'session-git' },
  { id: 'session-struggle' },
]
/** Timeline section: the full-width vertical event timeline. */
const SESSION_TIMELINE_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'session-vertical-timeline' },
]

export const Route = createFileRoute('/sessions/$id')({
  component: SessionDetailPage,
})

/**
 * Fires `onTrigger` whenever the URL hash equals `hash` — on mount and on any
 * later `hashchange` — then strips the hash back off the URL so re-navigating
 * to the same anchor (e.g. from the command palette) re-triggers it. The
 * command palette deep-links into this page with `#rename` / `#tags` to pop
 * the title editor or the tag picker open.
 *
 * Both the title editor and the tag picker ran a byte-for-byte copy of this
 * effect; the hash-watch-and-strip behaviour is shared knowledge (and the tag
 * picker's copy was even commented "Mirror of EditableTitle's hash handling"),
 * so it lives here once. The action and the watched anchor are the only
 * differences, passed in as arguments.
 *
 * The listener is re-installed if `hash` / `onTrigger` change. Re-install is
 * cheap (add/remove a `hashchange` listener) and the re-run's `checkHash()` is
 * a no-op once the hash has already been stripped, so callers can pass inline
 * arrows without memoising them.
 *
 * @param hash - The anchor to match, including the leading `#` (e.g. `#rename`)
 * @param onTrigger - Run when the hash matches
 */
function useHashTrigger(hash: string, onTrigger: () => void): void {
  useEffect(() => {
    if (typeof window === 'undefined') return
    const checkHash = (): void => {
      if (window.location.hash === hash) {
        onTrigger()
        history.replaceState(null, '', window.location.pathname)
      }
    }
    checkHash()
    window.addEventListener('hashchange', checkHash)
    return (): void => window.removeEventListener('hashchange', checkHash)
  }, [hash, onTrigger])
}

/** Cap on the length of a title derived from the first user prompt, so the
 *  identity strip stays single-line; longer text is truncated with an ellipsis. */
const DERIVED_TITLE_MAX_LENGTH = 80
/** Minimum cleaned-prompt length worth using as a derived title — shorter
 *  fragments (e.g. a bare "ok") are skipped in favour of the next message. */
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

/**
 * Flattens a message's `content` (which may be a plain string or an array of
 * typed content blocks) into the user-visible text, ignoring non-text blocks
 * like tool calls. Used by {@link deriveTitleFromEvents} to find a prompt
 * worth turning into a title.
 */
function asUserText(content: unknown): string {
  return textBlocksOf(content).join('\n')
}

/**
 * Picks a human-readable title from a session's events by walking to the first
 * user message with enough signal, stripping slash-command framing, and
 * collapsing it to a single truncated line. Lets the detail page show a
 * meaningful heading instead of a bare `session:<id>` when no title was saved.
 */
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

/**
 * Renders the `/sessions/$id` detail screen: the full per-session overview —
 * identity strip, editable title and tags, lineage (forks/branches/PRs),
 * conversation timeline, token and tool breakdowns, and the agent-dispatch
 * (subagents) section. The primary drill-down for a single session.
 */
function SessionDetailPage(): React.ReactElement {
  const { id } = Route.useParams()
  const [openAgent, setOpenAgent] = useState<Subagent | null>(null)

  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible across all four section grids and surfaces resize / hide / drag
  // affordances. Mirrors the `/tokens`, `/`, and `/pages` "Edit layout"
  // toggle (#338).
  const [isEditMode, setIsEditMode] = useState(false)

  // Per-section manifest state for the registry-driven grids on this
  // page. Each section gets its own localStorage key
  // (`session-<slug>`) so a user's per-section layout doesn't bleed
  // across sections. Chrome state is keyed by section, not by
  // session id — layout is a preference, not a per-session datum.
  const [contextManifest, setContextManifest] = useManifestState({
    storageKey: 'session-context',
    defaultManifest: SESSION_CONTEXT_DEFAULT_MANIFEST,
  })
  const [activityManifest, setActivityManifest] = useManifestState({
    storageKey: 'session-activity',
    defaultManifest: SESSION_ACTIVITY_DEFAULT_MANIFEST,
  })
  const [statusManifest, setStatusManifest] = useManifestState({
    storageKey: 'session-status',
    defaultManifest: SESSION_STATUS_DEFAULT_MANIFEST,
  })
  const [timelineManifest, setTimelineManifest] = useManifestState({
    storageKey: 'session-timeline',
    defaultManifest: SESSION_TIMELINE_DEFAULT_MANIFEST,
  })

  // The four card sections, ordered as they render, for the cross-section
  // move helper (#338 follow-up). Each card's edit-mode "Move to section"
  // menu offers the OTHER three; picking one relocates the card's manifest
  // entry from its section to the target. Labels match the SectionLabel
  // headers below so the menu reads in the section's own name.
  const moveSections: ManifestSection[] = [
    {
      key: 'context',
      label: 'Context',
      manifest: contextManifest,
      setManifest: setContextManifest,
    },
    {
      key: 'activity',
      label: 'Activity',
      manifest: activityManifest,
      setManifest: setActivityManifest,
    },
    {
      key: 'status',
      label: 'Status',
      manifest: statusManifest,
      setManifest: setStatusManifest,
    },
    {
      key: 'timeline',
      label: 'Timeline',
      manifest: timelineManifest,
      setManifest: setTimelineManifest,
    },
  ]

  // Still call useSessionConversation here so the route can derive
  // the page title from the first user message, surface the
  // events==0 empty state, and gate page-level loading/error
  // messaging. The migrated panels each call this hook themselves;
  // TanStack Query dedupes all of them into one network round-trip.
  const { data, isLoading, error } = useSessionConversation(
    id,
    SESSION_CONVERSATION_LIMIT,
  )

  // Heartbeat-based live signal. SSE moved to the /events sub-route so the
  // overview doesn't open a per-event stream just to render the timeline.
  const { data: liveData } = useLiveSessions()
  const liveState: 'connecting' | 'live' | 'idle' | 'off' =
    liveData?.sessions.some((session) => session.session_id === id) === true
      ? 'live'
      : 'off'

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
  const gitBranches = detailParsed.success ? detailParsed.data.git_branches : []
  const pullRequests = detailParsed.success
    ? detailParsed.data.pullRequests
    : []
  const lineageSummary = detailParsed.success
    ? detailParsed.data.lineage_summary
    : null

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
    // PageProvider publishes this page's active sessionId into context so the
    // registry-driven session cards below read it via usePageContext() instead
    // of a prop (#338). No `range` is passed — the session cards ignore it, so
    // the provider's `'7d'` default stands.
    <PageProvider sessionId={id}>
      <div className="min-h-screen bg-background text-foreground">
        <div className="mx-auto max-w-screen-2xl space-y-4 px-6 py-6">
          {sessionMeta && (
            <SessionIdentity
              session={sessionMeta}
              eventCount={data?.total}
              liveState={liveState}
              forkedFrom={forkedFrom}
              branches={branches}
              gitBranches={gitBranches}
              pullRequests={pullRequests}
              lineageSummary={lineageSummary}
              titleSlot={
                <EditableTitle
                  sessionId={id}
                  title={sessionMeta.title}
                  userTitle={sessionMeta.user_title}
                  fallback={derivedTitle}
                />
              }
              tagSlot={<TagRow sessionId={id} tags={sessionMeta.tags} />}
            />
          )}

          {sessionMeta && (
            <CredentialTimelineStrip
              startedAtIso={sessionMeta.started_at}
              endIso={sessionMeta.last_event_ts ?? sessionMeta.ended_at}
            />
          )}

          <ConversationLoadStates
            isLoading={isLoading}
            error={error}
            isEmpty={data !== undefined && data.events.length === 0}
            emptyMessage="No events in this session — JSONL exists but has no parseable lines."
          />
          {data && data.events.length > 0 && (
            <>
              {/* Layout-edit toggle, mirroring `/tokens` and `/`. In edit
                  mode every card across all four section grids pins its
                  chrome and shows resize / hide / drag. */}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={(): void => setIsEditMode((previous) => !previous)}
                  aria-pressed={isEditMode}
                  className="shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
                >
                  {isEditMode ? 'Done' : 'Edit layout'}
                </button>
              </div>

              {/* Diagnostics strip is self-fetching; no props needed
                  beyond the session id. It's NOT a MagpieCard (it's a
                  tile-strip section above the cards). */}
              <SessionDiagnostics sessionId={id} />

              {/* Section headers name the four card groups so the edit-mode
                  "Move to section" menu reads in the user's own section
                  names (#338 follow-up — sessions had no labels before). */}
              <section>
                <SectionLabel label="Context" />
                <RegistryCardGrid
                  manifest={contextManifest}
                  onManifestChange={setContextManifest}
                  isEditMode={isEditMode}
                  {...sectionMoveProps(moveSections, 'context')}
                />
              </section>

              <section>
                <SectionLabel label="Activity" />
                <RegistryCardGrid
                  manifest={activityManifest}
                  onManifestChange={setActivityManifest}
                  isEditMode={isEditMode}
                  {...sectionMoveProps(moveSections, 'activity')}
                />
              </section>

              {/* Subagents inline (not migrated) sits in its own row
                  above the Status grid because its `useSessionSubagents`
                  lifecycle differs from the events-derived panels
                  below. SignalEvidence likewise stays inline. */}
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-4">
                <SubagentsSection parentSessionId={id} onOpen={setOpenAgent} />
              </div>

              <section>
                <SectionLabel label="Status" />
                <RegistryCardGrid
                  manifest={statusManifest}
                  onManifestChange={setStatusManifest}
                  isEditMode={isEditMode}
                  {...sectionMoveProps(moveSections, 'status')}
                />
              </section>

              <SignalEvidence sessionId={id} />

              <section>
                <SectionLabel label="Timeline" />
                <RegistryCardGrid
                  manifest={timelineManifest}
                  onManifestChange={setTimelineManifest}
                  isEditMode={isEditMode}
                  {...sectionMoveProps(moveSections, 'timeline')}
                />
              </section>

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
    </PageProvider>
  )
}

// ─── Subagents section ────────────────────────────────────────────────────

/**
 * Formats a millisecond duration into the most readable unit (ms / s / m / h)
 * for the subagent rows, rendering a dash for null. Kept terse because it
 * appears inline in dense dispatch tables.
 */
function fmtDuration(ms: number | null): string {
  if (ms == null) return '—'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)}m`
  return `${(ms / 3_600_000).toFixed(1)}h`
}

/**
 * Pass-through from each subagent's `.meta.json#agentType`; sync code does not enumerate
 * these keys, so unknown values fall through to neutral styling via agentTypeClass().
 */
const AGENT_TYPE_COLOR: Record<string, string> = {
  Explore: 'text-status-cyan border-status-cyan/30 bg-status-cyan/5',
  'general-purpose':
    'text-status-amber border-status-amber/30 bg-status-amber/5',
  Plan: 'text-primary border-primary/30 bg-primary/5',
  Agent: 'text-primary border-primary/30 bg-primary/5',
}
/**
 * Maps a subagent's `agentType` to its badge colour classes via
 * {@link AGENT_TYPE_COLOR}, falling back to neutral styling for null or
 * unrecognised types so new agent kinds still render without a code change.
 */
function agentTypeClass(agentType: string | null): string {
  if (!agentType) return 'text-muted-foreground border-border bg-muted'
  return (
    AGENT_TYPE_COLOR[agentType] ??
    'text-muted-foreground border-border bg-muted'
  )
}

/**
 * Renders the "Agent dispatches" card on the session detail page: the list of
 * subagents this session spawned, with type badges and durations. Selecting a
 * row calls `onOpen` to surface that subagent's transcript in
 * {@link SubagentDrawer}.
 */
function SubagentsSection({
  parentSessionId,
  onOpen,
}: {
  parentSessionId: string
  onOpen: (sa: Subagent) => void
}): React.ReactElement {
  const { data, isLoading, isError, error } =
    useSessionSubagents(parentSessionId)

  if (isError)
    return (
      <div className="rounded-xl border border-status-red/30 bg-status-red/5 px-4 py-3 font-mono text-status-red text-xs">
        Failed to load subagents: {errorMessage(error)}
      </div>
    )

  if (isLoading) {
    return (
      <div
        id="card-agent-dispatches"
        className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
      >
        <span className="font-mono text-muted-foreground text-xs uppercase tracking-widest">
          Agent dispatches
        </span>
        <p className="mt-2 font-sans text-muted-foreground text-xs">Loading…</p>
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
        <span className="font-mono text-muted-foreground text-xs uppercase tracking-widest">
          Agent dispatches
        </span>
        <p className="mt-2 font-sans text-muted-foreground text-xs">
          No subagents dispatched.
        </p>
      </div>
    )
  }

  const totalTokens = subagents.reduce(
    (sum, subagent) => sum + subagent.total_tokens,
    0,
  )

  return (
    <div
      id="card-agent-dispatches"
      className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
    >
      <span className="font-mono text-muted-foreground text-xs uppercase tracking-widest">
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
            onClick={(): void => onOpen(sa)}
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
            <div className="mt-1.5 font-mono text-muted-foreground text-xs">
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

/**
 * Slide-over drawer that loads and renders a single subagent's conversation
 * transcript on demand, opened from {@link SubagentsSection}. Kept out of the
 * main page tree so the (potentially large) sub-conversation only fetches when
 * a dispatch is actually inspected.
 */
function SubagentDrawer({
  parentSessionId,
  subagent,
  onClose,
}: {
  parentSessionId: string
  subagent: Subagent
  onClose: () => void
}): React.ReactElement {
  const { data, isLoading, isError, error } = useSubagentConversation({
    parentSessionId,
    agentId: subagent.agent_id,
    limit: SESSION_CONVERSATION_LIMIT,
  })

  // Esc to close + body-scroll lock
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return (): void => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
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
            <div id={headerId} className="truncate text-foreground text-sm">
              {subagent.description ?? 'no description'}
            </div>
            <div className="mt-1 font-mono text-muted-foreground text-xs">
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
            <div className="font-mono text-muted-foreground text-sm">
              Loading subagent's events…
            </div>
          )}
          {isError && (
            <div className="rounded border border-status-red/30 bg-status-red/5 px-3 py-2 font-mono text-status-red text-xs">
              Failed to load events: {errorMessage(error)}
            </div>
          )}
          {data && data.events.length === 0 && (
            <div className="font-mono text-muted-foreground text-sm">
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
              {data.events.map((event) => (
                <EventCard
                  key={`${event.event_index}-${event.uuid ?? ''}`}
                  event={event}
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

/**
 * Inline-editable session heading in the identity strip: shows the current
 * title (user-set, ai-derived, or fallback) and, on click, lets the operator
 * rename it, persisting via the title mutation. The session's authoritative
 * display name lives here.
 */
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
}): React.ReactElement {
  const resolved =
    userTitle ?? title ?? fallback ?? `session:${shortId(sessionId)}`
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(userTitle ?? title ?? '')
  const renameMutation = useRenameSession()

  // Auto-open the editor when the command palette navigates here with
  // `#rename`. Watches the hash directly because TanStack Router's hash
  // changes don't always trigger a route remount.
  useHashTrigger('#rename', () => setEditing(true))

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

  const commit = (value: string | null): void => {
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
          onClick={(): void => setEditing(true)}
          className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
          title="Rename session"
        >
          <Pencil size={12} />
        </button>
        {userTitle && (
          <button
            type="button"
            onClick={(): void => commit(null)}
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
        onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
          setDraft(event.target.value)
        }
        onKeyDown={(event: React.KeyboardEvent): void => {
          if (event.key === 'Enter') commit(draft.trim() || null)
          else if (event.key === 'Escape') setEditing(false)
        }}
        className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-foreground text-lg outline-none focus:border-primary"
        placeholder={title ?? 'Title'}
      />
      <button
        type="button"
        onClick={(): void => commit(draft.trim() || null)}
        disabled={renameMutation.isPending}
        className="rounded p-1 text-status-green hover:bg-status-green/10 disabled:opacity-50"
        title="Save"
      >
        <Check size={14} />
      </button>
      <button
        type="button"
        onClick={(): void => setEditing(false)}
        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Cancel"
      >
        <X size={14} />
      </button>
    </div>
  )
}

/**
 * Renders the session's tag chips with attach/detach controls and a picker
 * popover, persisting changes via the attach/detach tag mutations. The
 * interactive tagging surface on the session detail page.
 */
function TagRow({
  sessionId,
  tags,
}: {
  sessionId: string
  tags: Tag[]
}): React.ReactElement {
  const [pickerOpen, setPickerOpen] = useState(false)
  const { data: tagsData } = useTags()
  const detachMutation = useDetachTag()
  const attachMutation = useAttachTag()
  const createMutation = useCreateTag()
  const [newName, setNewName] = useState('')

  // `#tags` from the command palette pops the picker open.
  useHashTrigger('#tags', () => setPickerOpen(true))

  const allTags = tagsData?.tags ?? []
  const attachedSlugs = new Set(tags.map((tag) => tag.slug))

  const attach = (tagId: string): void =>
    attachMutation.mutate({ sessionId, tagId })
  const detach = (tagId: string): void =>
    detachMutation.mutate({ sessionId, tagId })

  const createAndAttach = (): void => {
    const name = newName.trim()
    if (!name) return
    createMutation.mutate(name, {
      onSuccess: (tag: Tag): void => {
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
          onClick={(): void => detach(tag.tag_id)}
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
        onToggle={(event: React.SyntheticEvent<HTMLDetailsElement>): void =>
          setPickerOpen((event.target as HTMLDetailsElement).open)
        }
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setNewName(event.target.value)
              }
              onKeyDown={(event: React.KeyboardEvent): void => {
                if (event.key === 'Enter') createAndAttach()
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
                  onClick={(): void =>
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
