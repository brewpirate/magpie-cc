import { Link } from '@tanstack/react-router'
import { useSessionTimeline } from '@/hooks/useQueries'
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
import { cn } from '@/components/ui/utils'
import type { SessionEvent } from '@/lib/api'
import { fmtTokens, shortenToolName } from '@/lib/format'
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

const LANE_LABEL: Record<LaneKey, string> = {
  lifecycle: 'session',
  subagent: 'subagents',
  skill: 'skills',
  task: 'tasks',
  error: 'errors',
  compaction: 'compactions',
  tool: 'tools',
}

const DEFAULT_ENABLED: ReadonlySet<LaneKey> = new Set<LaneKey>([
  'lifecycle',
  'subagent',
  'skill',
  'task',
  'error',
  'compaction',
])

interface TimelineItem {
  key: string
  tsMs: number
  lane: LaneKey
  title: string
  detail?: string
}

interface ToolUseBlock {
  type: 'tool_use'
  name?: string
  input?: Record<string, unknown>
}

function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

const COMMAND_NAME_PATTERN = /<command-name>([^<]+)<\/command-name>/gu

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

const LANE_ACCENT: Record<LaneKey, string> = {
  lifecycle: 'border-primary/60 bg-primary/10 text-primary',
  subagent: 'border-status-cyan/60 bg-status-cyan/10 text-status-cyan',
  skill: 'border-status-amber/60 bg-status-amber/10 text-status-amber',
  task: 'border-status-green/60 bg-status-green/10 text-status-green',
  error: 'border-status-red/60 bg-status-red/10 text-status-red',
  compaction: 'border-status-orange/60 bg-status-orange/10 text-status-orange',
  tool: 'border-border bg-muted text-muted-foreground',
}

const LANE_ICON: Record<LaneKey, React.ComponentType<{ size?: number }>> = {
  lifecycle: Play,
  subagent: Bot,
  skill: Sparkles,
  task: ListChecks,
  error: AlertTriangle,
  compaction: Scissors,
  tool: Hammer,
}

const ENDED_ICON: typeof Square = Square

const LANE_DOT: Record<LaneKey, string> = {
  lifecycle: 'bg-primary',
  subagent: 'bg-status-cyan',
  skill: 'bg-status-amber',
  task: 'bg-status-green',
  error: 'bg-status-red',
  compaction: 'bg-status-orange',
  tool: 'bg-muted-foreground/40',
}

function formatItemTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
}

/** Props for the vertical timeline card on `/sessions/$id` — top-to-bottom event list scoped to one session. */
export interface SessionVerticalTimelineProps {
  sessionId: string
  events: readonly SessionEvent[]
  startedAt: string | null
  endedAt: string | null
}

/**
 * Filterable vertical chronological timeline of session-significant events.
 * Replaces the horizontal brush chart on the overview — same data, different
 * scan affordance. Each lane can be toggled with the chip strip; tools are
 * off by default because including every tool call buries the noteworthy
 * moments.
 *
 * Skill markers come from the lighter-weight `/timeline` endpoint so we
 * don't have to walk the event stream a second time for them.
 */
export function SessionVerticalTimeline({
  sessionId,
  events,
  startedAt,
  endedAt,
}: SessionVerticalTimelineProps): React.ReactElement {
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
    <div
      id="card-vertical-timeline"
      className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <CardKicker>Timeline</CardKicker>
        <span className="font-mono text-muted-foreground text-xs">
          {visible.length} of {items.length} events visible
        </span>
      </div>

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
    </div>
  )
}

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

function CardKicker({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}
