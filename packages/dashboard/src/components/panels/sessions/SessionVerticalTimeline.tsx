import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  Bot,
  Hammer,
  ListChecks,
  Play,
  Scissors,
  Sparkles,
  Square,
} from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { cn } from '@/components/ui/utils'
import {
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
  useSessionDetails,
  useSessionTimeline,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { fmtTokens, shortenToolName } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'
import {
  COMPACTION_MIN_DROP_FRACTION,
  COMPACTION_MIN_DROP_TOKENS,
} from '@/lib/session-heuristics'

/**
 * Each lane the operator can toggle in the filter chip strip. The timeline
 * only renders items whose category is currently selected.
 */
type LaneKey =
  | 'lifecycle'
  | 'subagent'
  | 'skill'
  | 'task'
  | 'error'
  | 'compaction'
  | 'tool'

/** Human-facing chip text per lane — the short plural shown on the filter chips and in their tooltips. */
const LANE_LABEL: Record<LaneKey, string> = {
  lifecycle: 'session',
  subagent: 'subagents',
  skill: 'skills',
  task: 'tasks',
  error: 'errors',
  compaction: 'compactions',
  tool: 'tools',
}

/** Lanes shown on first render. The `tool` lane is intentionally omitted — every tool call on screen would bury the noteworthy moments. */
const DEFAULT_ENABLED: ReadonlySet<LaneKey> = new Set<LaneKey>([
  'lifecycle',
  'subagent',
  'skill',
  'task',
  'error',
  'compaction',
])

/** One rendered row in the vertical timeline — a single noteworthy moment with its lane, label, time, and optional detail line. */
interface TimelineItem {
  key: string
  tsMs: number
  lane: LaneKey
  title: string
  detail?: string
}

/** The minimal shape of a tool_use content block the builder reads — just enough to classify the call and pull a TaskCreate/TaskUpdate subject. */
interface ToolUseBlock {
  type: 'tool_use'
  name?: string
  input?: Record<string, unknown>
}

/** Narrows an opaque content block to a tool_use block so the builder can read its name/input without unchecked casts. */
function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

/** Matches the `<command-name>…</command-name>` tags Claude Code emits in user text when a slash command runs. */
const COMMAND_NAME_PATTERN = /<command-name>([^<]+)<\/command-name>/gu

/**
 * Pulls slash-command names out of a message's content. Commands arrive as
 * `<command-name>` tags inside user text rather than as tool_use blocks, so
 * they need their own extraction pass before they can be placed on the skill
 * lane.
 */
function extractCommandsFromContent(content: unknown): string[] {
  const out: string[] = []
  const collect = (text: string): void => {
    for (const match of text.matchAll(COMMAND_NAME_PATTERN)) {
      out.push(match[1])
    }
  }
  if (typeof content === 'string') {
    collect(content)
    return out
  }
  if (Array.isArray(content)) {
    for (const block of content) {
      if (
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: unknown }).type === 'text'
      ) {
        const text = (block as { text?: unknown }).text
        if (typeof text === 'string') collect(text)
      }
    }
  }
  return out
}

/** Reports whether a message's content carries a failed tool_result, so the builder can surface an `error`-lane marker for that turn. */
function hasErrorResult(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'tool_result' &&
      (block as { is_error?: unknown }).is_error === true
    ) {
      return true
    }
  }
  return false
}

/** Inputs to {@link buildItems} — the event stream plus the server's pre-computed skill and subagent markers and the session's start/end bounds. */
interface BuildItemsOpts {
  events: readonly SessionEvent[]
  skillMarkers: ReadonlyArray<{
    timestamp_ms: number
    skill_name: string | null
    tool_use_id: string
  }>
  agentLanes: ReadonlyArray<{
    started_ms: number
    ended_ms: number
    label: string
    agent_type: string | null
  }>
  startedMs: number
  endedMs: number | null
}

/**
 * Walks the session's events plus the lighter-weight skill/agent markers and
 * flattens everything into a single chronologically-sorted list the timeline
 * can render. This is where the raw event stream becomes "noteworthy moments":
 * lifecycle start/end, detected context compactions, skill and slash-command
 * fires, subagent runs, task create/update, tool_result errors, and generic
 * tool calls. Centralising the derivation here keeps the component a pure
 * renderer over the result.
 */
function buildItems(opts: BuildItemsOpts): TimelineItem[] {
  const items: TimelineItem[] = []

  if (opts.startedMs > 0) {
    items.push({
      key: 'lifecycle-start',
      tsMs: opts.startedMs,
      lane: 'lifecycle',
      title: 'Session started',
    })
  }

  // Detect autocompact-style drops in per-turn context size. The "drop"
  // event materialises on the *post-drop* turn; we attribute the marker to
  // that turn's timestamp so it lands on the timeline where the operator
  // would see the dip in the growth chart.
  const usageTurns: Array<{ tsMs: number; total: number; eventIndex: number }> =
    []
  for (const event of opts.events) {
    const usage = event.message?.usage
    if (!usage) continue
    const total =
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0)
    const tsMs =
      event.ts_ms ?? (event.timestamp ? new Date(event.timestamp).getTime() : 0)
    if (tsMs === 0) continue
    usageTurns.push({ tsMs, total, eventIndex: event.event_index })
  }
  for (let i = 1; i < usageTurns.length; i++) {
    const previousTurn = usageTurns[i - 1]
    const current = usageTurns[i]
    const dropAmount = previousTurn.total - current.total
    if (
      dropAmount >= COMPACTION_MIN_DROP_TOKENS &&
      dropAmount >= previousTurn.total * COMPACTION_MIN_DROP_FRACTION
    ) {
      // Both values are gated by COMPACTION_MIN_DROP_TOKENS (50_000), so
      // fmtTokens' `<1000` branch is unreachable here — it always lands in K
      // or M tier with the same precision as the previous inline formatter.
      const peakLabel = fmtTokens(previousTurn.total)
      const droppedLabel = fmtTokens(dropAmount)
      items.push({
        key: `compaction-${current.eventIndex}`,
        tsMs: current.tsMs,
        lane: 'compaction',
        title: 'Context compacted',
        detail: `dropped ${droppedLabel} tokens · peak ${peakLabel}`,
      })
    }
  }

  for (const marker of opts.skillMarkers) {
    items.push({
      key: `skill-${marker.tool_use_id}`,
      tsMs: marker.timestamp_ms,
      lane: 'skill',
      title: marker.skill_name ?? 'unknown skill',
    })
  }

  for (const lane of opts.agentLanes) {
    items.push({
      key: `agent-${lane.started_ms}-${lane.label}`,
      tsMs: lane.started_ms,
      lane: 'subagent',
      title: `${lane.agent_type ?? 'agent'} · ${lane.label}`,
      detail:
        lane.ended_ms > lane.started_ms
          ? `ran ${Math.round((lane.ended_ms - lane.started_ms) / 1000)}s`
          : undefined,
    })
  }

  for (const event of opts.events) {
    const content = event.message?.content
    const tsMs =
      event.ts_ms ?? (event.timestamp ? new Date(event.timestamp).getTime() : 0)
    if (tsMs === 0) continue

    if (hasErrorResult(content)) {
      items.push({
        key: `error-${event.event_index}`,
        tsMs,
        lane: 'error',
        title: 'tool_result error',
      })
    }

    // Slash commands arrive as user text, not tool_use blocks — surface them
    // on the `skill` lane alongside the server-tracked Skill markers so the
    // operator sees /frontend-design:frontend-design land on the timeline.
    for (const command of extractCommandsFromContent(content)) {
      const label = command.startsWith('/') ? command.slice(1) : command
      items.push({
        key: `command-${event.event_index}-${label}`,
        tsMs,
        lane: 'skill',
        title: label,
        detail: 'slash command',
      })
    }

    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      const name = block.name
      if (name === 'TaskCreate') {
        const subject =
          typeof block.input?.subject === 'string'
            ? block.input.subject
            : '(no subject)'
        items.push({
          key: `taskcreate-${event.event_index}-${subject}`,
          tsMs,
          lane: 'task',
          title: 'TaskCreate',
          detail: subject,
        })
      } else if (name === 'TaskUpdate') {
        const status =
          typeof block.input?.status === 'string' ? block.input.status : null
        items.push({
          key: `taskupdate-${event.event_index}-${status ?? 'idk'}`,
          tsMs,
          lane: 'task',
          title: status ? `TaskUpdate · ${status}` : 'TaskUpdate',
        })
      } else if (name != null) {
        // Generic tool call — only surfaced when the operator opts the
        // `tool` lane in. Otherwise we'd drown the timeline.
        items.push({
          key: `tool-${event.event_index}-${name}`,
          tsMs,
          lane: 'tool',
          title: shortenToolName(name),
        })
      }
    }
  }

  if (opts.endedMs != null && opts.endedMs > opts.startedMs) {
    items.push({
      key: 'lifecycle-end',
      tsMs: opts.endedMs,
      lane: 'lifecycle',
      title: 'Session ended',
    })
  }

  items.sort((first, second) => first.tsMs - second.tsMs)
  return items
}

/** Tailwind border/background/text classes per lane — the accent palette shared by the filter chips and the row icons so a lane reads the same colour everywhere. */
const LANE_ACCENT: Record<LaneKey, string> = {
  lifecycle: 'border-primary/60 bg-primary/10 text-primary',
  subagent: 'border-status-cyan/60 bg-status-cyan/10 text-status-cyan',
  skill: 'border-status-amber/60 bg-status-amber/10 text-status-amber',
  task: 'border-status-green/60 bg-status-green/10 text-status-green',
  error: 'border-status-red/60 bg-status-red/10 text-status-red',
  compaction: 'border-status-orange/60 bg-status-orange/10 text-status-orange',
  tool: 'border-border bg-muted text-muted-foreground',
}

/** Lucide icon per lane — drawn in both the filter chips and the timeline rows so each event type is recognisable without reading the label. */
const LANE_ICON: Record<LaneKey, React.ComponentType<{ size?: number }>> = {
  lifecycle: Play,
  subagent: Bot,
  skill: Sparkles,
  task: ListChecks,
  error: AlertTriangle,
  compaction: Scissors,
  tool: Hammer,
}

/** The session-end marker uses a filled square (not the lifecycle Play icon) so the terminal row visually reads as a stop, not another start. */
const ENDED_ICON: typeof Square = Square

/** Dot background colour per lane — the small marker on the vertical rail; lower opacity for tools so they recede when the lane is enabled. */
const LANE_DOT: Record<LaneKey, string> = {
  lifecycle: 'bg-primary',
  subagent: 'bg-status-cyan',
  skill: 'bg-status-amber',
  task: 'bg-status-green',
  error: 'bg-status-red',
  compaction: 'bg-status-orange',
  tool: 'bg-muted-foreground/40',
}

/** Formats a timeline item's epoch-millis timestamp as a wall-clock time so each row shows when it happened, not how long ago. */
function formatItemTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
}

/** Conversation response shape narrowed to the events the body needs. */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Inputs to {@link SessionVerticalTimelineBody}. */
interface SessionVerticalTimelineBodyProps {
  sessionId: string
  events: readonly SessionEvent[]
  startedAt: string | null
  endedAt: string | null
}

/**
 * Body of the loaded card: chip-strip + dotted vertical timeline.
 * Holds its own local lane-filter state — that's why the lifecycle is
 * handled inline at the wrapper rather than via MagpieQueryCard's
 * render-prop alone (the wrapper threads `events` + window bounds in,
 * the body owns the filter UI).
 */
function SessionVerticalTimelineBody({
  sessionId,
  events,
  startedAt,
  endedAt,
}: SessionVerticalTimelineBodyProps): React.ReactElement {
  const [enabled, setEnabled] = useState<ReadonlySet<LaneKey>>(DEFAULT_ENABLED)
  const { data: timelineData } = useSessionTimeline(sessionId)

  const items = useMemo(() => {
    const startedMs = startedAt ? new Date(startedAt).getTime() : 0
    const endedMs = endedAt ? new Date(endedAt).getTime() : null
    return buildItems({
      events,
      skillMarkers: timelineData?.skill_markers ?? [],
      agentLanes: timelineData?.agent_lanes ?? [],
      startedMs,
      endedMs,
    })
  }, [events, timelineData, startedAt, endedAt])

  const visible = useMemo(
    () => items.filter((timelineItem) => enabled.has(timelineItem.lane)),
    [items, enabled],
  )

  function toggleLane(lane: LaneKey): void {
    setEnabled((current) => {
      const next = new Set(current)
      if (next.has(lane)) next.delete(lane)
      else next.add(lane)
      return next
    })
  }

  const lifecycleCounts = useMemo(() => {
    const counts: Record<LaneKey, number> = {
      lifecycle: 0,
      subagent: 0,
      skill: 0,
      task: 0,
      error: 0,
      compaction: 0,
      tool: 0,
    }
    for (const timelineItem of items) counts[timelineItem.lane]++
    return counts
  }, [items])

  return (
    <>
      <p className="font-mono text-muted-foreground text-xs">
        {visible.length} of {items.length} events visible
      </p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {(Object.keys(LANE_LABEL) as LaneKey[]).map((lane) => {
          const isOn = enabled.has(lane)
          const Icon = LANE_ICON[lane]
          return (
            <button
              type="button"
              key={lane}
              onClick={(): void => toggleLane(lane)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors',
                isOn
                  ? LANE_ACCENT[lane]
                  : 'border-border bg-transparent text-muted-foreground hover:text-foreground',
              )}
              title={`${LANE_LABEL[lane]} · ${lifecycleCounts[lane]} item${lifecycleCounts[lane] === 1 ? '' : 's'}`}
            >
              <Icon size={11} />
              {LANE_LABEL[lane]}
              <span className="text-muted-foreground/70">
                {lifecycleCounts[lane]}
              </span>
            </button>
          )
        })}
      </div>

      <div className="relative mt-5 pl-5">
        {/* Vertical rail */}
        <div
          className="absolute top-1.5 bottom-1.5 left-[7px] w-px bg-border"
          aria-hidden
        />
        {visible.length === 0 ? (
          <p className="font-mono text-muted-foreground text-xs">
            No items in the active lanes — pick a chip.
          </p>
        ) : (
          <ol className="space-y-3">
            {visible.map((timelineItem) => (
              <TimelineRow
                key={timelineItem.key}
                item={timelineItem}
                sessionId={sessionId}
              />
            ))}
          </ol>
        )}
      </div>
    </>
  )
}

/**
 * Filterable vertical chronological timeline of session-significant
 * events. Replaces the horizontal brush chart on the overview — same
 * data, different scan affordance. Each lane can be toggled with the
 * chip strip; tools are off by default because including every tool
 * call buries the noteworthy moments.
 *
 * Self-fetching — owns `useSessionConversation` for the events and
 * `useSessionDetails` for the window bounds (started_at /
 * ended_at / last_event_ts). The timeline endpoint
 * ({@link useSessionTimeline}) for skill markers + agent lanes is
 * fetched inside the body so its loading state doesn't gate the
 * primary lifecycle (skill markers degrade to empty gracefully).
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function SessionVerticalTimeline(
  props: { id: string; sessionId: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, sessionId, ...gridProps } = props
  const conversationQuery = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: detailEnvelope } = useSessionDetails(sessionId)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const sessionMeta = detailParsed.success
    ? detailParsed.data.session
    : undefined
  // Use ended_at when set; fall back to last_event_ts so a running
  // interactive session (which keeps ended_at null until it formally
  // ends — see #154) still shows its rendered active region against
  // the *data-ends-here* bound.
  const endedAt = sessionMeta?.ended_at ?? sessionMeta?.last_event_ts ?? null
  const startedAt = sessionMeta?.started_at ?? null

  return (
    <MagpieCard id={id} title="Timeline" defaultColSpan={4} {...gridProps}>
      <MagpieQueryCard
        query={conversationQuery}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="vertical timeline" />
        )}
      >
        {(loaded: ConversationEventsData): React.ReactElement => (
          <SessionVerticalTimelineBody
            sessionId={sessionId}
            events={loaded.events}
            startedAt={startedAt}
            endedAt={endedAt}
          />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}

/**
 * Renders a single dot-and-label row in the vertical timeline. Links to the
 * full events view so a click on any moment drops the operator into the raw
 * event stream at that point. Completed-task rows get the green dot treatment
 * regardless of lane so a finished TaskUpdate reads as "done" at a glance.
 */
function TimelineRow({
  item,
  sessionId,
}: {
  item: TimelineItem
  sessionId: string
}): React.ReactElement {
  const Icon = item.key === 'lifecycle-end' ? ENDED_ICON : LANE_ICON[item.lane]
  const completedLook =
    item.lane === 'task' && /completed/iu.test(item.title) ? 'completed' : null
  return (
    <li className="relative">
      <span
        className={cn(
          'absolute top-1.5 size-2.5 -translate-x-[14px] rounded-full border border-border',
          completedLook != null ? 'bg-status-green' : LANE_DOT[item.lane],
        )}
        aria-hidden
      />
      <Link
        to="/sessions/$id/events"
        params={{ id: sessionId }}
        className="block rounded-lg border border-transparent px-3 py-2 transition-colors hover:border-border hover:bg-muted/30"
      >
        <div className="flex items-baseline gap-2">
          <Icon
            size={11}
            className={cn(
              'shrink-0',
              LANE_ACCENT[item.lane].split(' ').slice(-1)[0],
            )}
          />
          <span className="truncate font-mono text-foreground text-xs">
            {item.title}
          </span>
          <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground/70">
            {formatItemTime(item.tsMs)}
          </span>
        </div>
        {item.detail && (
          <p className="mt-0.5 truncate pl-5 font-mono text-[11px] text-muted-foreground/80">
            {item.detail}
          </p>
        )}
      </Link>
    </li>
  )
}
