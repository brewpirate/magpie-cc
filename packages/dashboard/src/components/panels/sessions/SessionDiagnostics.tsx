import { AlertTriangle, Scissors } from 'lucide-react'
import type React from 'react'
import { findAutocompactDrops } from '@/components/panels/sessions/ContextWindowCard'
import { mergeClassNames } from '@/components/ui/utils'
import {
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
  useSessionDetails,
  useSessionTimeline,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { fmtCost } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'

/**
 * The set of headline numbers rendered by the "At a glance" strip, produced in
 * one pass by {@link computeDiagnostics}. `estimatedCost` is a fallback used
 * only when the session row has no persisted cost.
 */
interface DiagnosticCounts {
  compactions: number
  errors: number
  subagents: number
  tasksCreated: number
  estimatedCost: number
}

/**
 * The minimal `tool_use` block shape this card reads — only `name` is needed
 * to recognise a TaskCreate call; everything else in the block is ignored.
 */
interface ToolUseBlock {
  type: 'tool_use'
  name?: string
}

/**
 * Type guard for a `tool_use` content block. Narrows the loosely-typed event
 * JSON before reading `name` when tallying TaskCreate calls.
 */
function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

/**
 * Counts the tool_result blocks flagged `is_error: true` within one message's
 * content array. Reads the loosely-typed JSON defensively (no schema at this
 * boundary) so a malformed block is skipped rather than throwing mid-reduce.
 */
function countErrors(content: unknown): number {
  if (!Array.isArray(content)) return 0
  let count = 0
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'tool_result' &&
      (block as { is_error?: unknown }).is_error === true
    ) {
      count++
    }
  }
  return count
}

/**
 * Inputs to {@link computeDiagnostics}. `subagentCount` is passed in rather
 * than derived from `events` because it comes from a separate timeline query
 * (agent lanes), not from the event stream itself.
 */
interface ComputeDiagnosticsOpts {
  events: readonly SessionEvent[]
  subagentCount: number
}

/**
 * Single-pass reduction over a session's events that produces every headline
 * number the strip shows: error count, tasks created, a coarse cost estimate
 * (used only when the persisted cost is missing), and compaction count
 * (inferred from drops in the running token total). Folded into one walk so a
 * long session is only traversed once per render.
 */
function computeDiagnostics(opts: ComputeDiagnosticsOpts): DiagnosticCounts {
  let errors = 0
  let tasksCreated = 0
  let estimatedCost = 0
  const growth: Array<{ index: number; total: number }> = []
  let eventIndex = 0

  for (const event of opts.events) {
    const content = event.message?.content
    errors += countErrors(content)

    if (Array.isArray(content)) {
      for (const block of content) {
        if (!isToolUseBlock(block)) continue
        if (block.name === 'TaskCreate') tasksCreated++
      }
    }

    const usage = event.message?.usage
    if (usage) {
      const inputTokens = usage.input_tokens ?? 0
      const outputTokens = usage.output_tokens ?? 0
      const cacheReadTokens = usage.cache_read_input_tokens ?? 0
      const cacheCreateTokens = usage.cache_creation_input_tokens ?? 0
      // Sonnet 4 rough estimate (cents). The real number comes from the
      // session row when available; this is only the fallback so the
      // tile never shows "—" mid-session.
      estimatedCost +=
        (inputTokens * 3 +
          outputTokens * 15 +
          cacheCreateTokens * 3.75 +
          cacheReadTokens * 0.3) /
        1_000_000
      const total = inputTokens + cacheCreateTokens + cacheReadTokens
      if (total > 0) growth.push({ index: eventIndex, total })
    }
    eventIndex++
  }

  const compactionDrops = findAutocompactDrops(growth)

  return {
    compactions: compactionDrops.length,
    errors,
    subagents: opts.subagentCount,
    tasksCreated,
    estimatedCost,
  }
}

/**
 * Props for {@link SessionDiagnostics}. Self-fetching now — only the
 * session id is required; events / cost / agent lanes are pulled from
 * TanStack-cached queries via the same id.
 */
export interface SessionDiagnosticsProps {
  sessionId: string
}

/**
 * "At a glance" KPI strip — the numbers the operator scans first to
 * decide whether anything's wrong before diving into the cards. Tiles
 * link to their corresponding card so a click drops you straight into
 * the drill-down view; the alarming tiles (errors, compactions) are
 * styled louder so they catch the eye even on a busy page.
 *
 * Self-fetching — owns three queries (conversation events, session
 * details for the persisted cost, and the timeline for agent_lanes).
 * All three calls dedupe with the matching subscriptions in sibling
 * panels via TanStack's query cache.
 *
 * NOT a {@link MagpieCard} — this is a tile strip that sits above the
 * card grid, not a card itself. Hide/collapse/drag wouldn't apply.
 */
export function SessionDiagnostics({
  sessionId,
}: SessionDiagnosticsProps): React.ReactElement {
  const { data: conversationData } = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: timelineData } = useSessionTimeline(sessionId)
  const { data: detailEnvelope } = useSessionDetails(sessionId)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const costUsd = detailParsed.success
    ? (detailParsed.data.session.cost_usd ?? null)
    : null

  const events = conversationData?.events ?? []
  const counts = computeDiagnostics({
    events,
    subagentCount: timelineData?.agent_lanes.length ?? 0,
  })

  const headlineCost = costUsd ?? counts.estimatedCost

  return (
    <section aria-labelledby="session-overview-kicker">
      <h2
        id="session-overview-kicker"
        className="mb-2 font-mono text-[10px] text-muted-foreground uppercase tracking-widest"
      >
        At a glance
      </h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Tile
          label="Compactions"
          value={counts.compactions.toLocaleString()}
          tone={counts.compactions > 0 ? 'warn' : 'neutral'}
          alarmIcon={Scissors}
          href="#card-context-window"
          alarmHint={
            counts.compactions > 0 ? 'context was compacted' : undefined
          }
        />
        <Tile
          label="Errors"
          value={counts.errors.toLocaleString()}
          tone={counts.errors > 0 ? 'bad' : 'neutral'}
          alarmIcon={AlertTriangle}
          href="#card-vertical-timeline"
          alarmHint={counts.errors > 0 ? 'tool errors observed' : undefined}
        />
        <Tile
          label="Cost"
          value={fmtCost(headlineCost)}
          tone="neutral"
          href="#card-token-breakdown"
        />
        <Tile
          label="Subagents"
          value={counts.subagents.toLocaleString()}
          tone="neutral"
          href="#card-agent-dispatches"
        />
        <Tile
          label="Tasks created"
          value={counts.tasksCreated.toLocaleString()}
          tone="neutral"
          href="#card-tasks"
        />
      </div>
    </section>
  )
}

/**
 * Severity of a diagnostics tile, driving its colour treatment: `'neutral'`
 * for informational counts, `'warn'` for noteworthy ones (compactions), and
 * `'bad'` for outright problems (errors).
 */
type TileTone = 'neutral' | 'warn' | 'bad'

/**
 * Props for a single {@link Tile} in the diagnostics strip. `href` is the
 * in-page anchor of the drill-down card the tile links to; `alarmIcon` /
 * `alarmHint` are only shown when `tone` flags a problem.
 */
interface TileProps {
  label: string
  value: string
  tone: TileTone
  href: string
  alarmIcon?: React.ComponentType<{ size?: number; className?: string }>
  alarmHint?: string
}

/**
 * A single KPI tile in the "At a glance" strip. Renders as an anchor that
 * scrolls to the matching drill-down card, and styles itself louder (border +
 * icon + hint) when `tone` is non-neutral so problem counts stand out on a
 * busy page.
 */
function Tile({
  label,
  value,
  tone,
  href,
  alarmIcon: Icon,
  alarmHint,
}: TileProps): React.ReactElement {
  const isAlarming = tone !== 'neutral'
  return (
    <a
      href={href}
      className={mergeClassNames(
        'group block rounded-lg border bg-card px-4 py-3 transition-colors',
        isAlarming
          ? 'border-current/40 hover:border-current/70'
          : 'border-border hover:border-primary/40',
      )}
    >
      <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest">
        {Icon && isAlarming && (
          <Icon
            size={11}
            className={mergeClassNames(
              tone === 'bad' && 'text-status-red',
              tone === 'warn' && 'text-status-amber',
            )}
          />
        )}
        <span
          className={mergeClassNames(
            tone === 'bad' && 'text-status-red/80',
            tone === 'warn' && 'text-status-amber/80',
            tone === 'neutral' && 'text-muted-foreground',
          )}
        >
          {label}
        </span>
      </div>
      <div
        className={mergeClassNames(
          'mt-1 tabular-nums',
          isAlarming
            ? 'font-bold text-3xl'
            : 'font-semibold text-2xl text-foreground',
          tone === 'bad' && 'text-status-red',
          tone === 'warn' && 'text-status-amber',
        )}
      >
        {value}
      </div>
      {alarmHint && (
        <p className="mt-1 font-mono text-[10px] text-muted-foreground/70">
          {alarmHint}
        </p>
      )}
    </a>
  )
}
