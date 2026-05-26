import { RotateCcw } from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useRef } from 'react'
import { Bar, BarChart, Brush, XAxis, YAxis } from 'recharts'
import { SessionTimelineChart } from '@/components/panels/command/SessionTimelineChart'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import type { SessionEvent } from '@/lib/api'
import { SESSION_TIMELINE_CHART_CONFIG } from '@/lib/chartConfigs'
import {
  COMPACTION_MIN_DROP_FRACTION,
  COMPACTION_MIN_DROP_TOKENS,
} from '@/lib/session-heuristics'

const MIN_BUCKETS_TO_RENDER = 2
const BRUSH_DEBOUNCE_MS = 180

/** BarChart plot-area geometry — shared between the chart props and the
 *  marker overlay below so the overlay always aligns with the brush. */
const Y_AXIS_WIDTH = 28
const CHART_MARGIN_RIGHT = 8
const BRUSH_HEIGHT = 40

/** Marker tick geometry in SVG viewBox units (0–100 scale). */
const MARKER_TICK_WIDTH = 0.4
const MARKER_TICK_OPACITY = 0.85

/**
 * Three ways to slice the bucketed session timeline:
 * - `counts`: stacked event-type bars (text / tool_use / errors / side-channel)
 * - `tokens`: stacked token sums per bucket (in / out / cache_create / cache_read)
 * - `lanes`: gantt-style agent/skill/error lanes, drawn by SessionTimelineChart
 */
export type TimelineMode = 'counts' | 'tokens' | 'lanes'

interface BucketRow {
  bucket_idx: number
  bucket_label: string
  bucket_ms: number
  bucket_seconds: number
  start_event_idx: number
  end_event_idx: number
  text: number
  tool_use: number
  errors: number
  side: number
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
  const date = new Date(ms)
  const hh = date.getHours().toString().padStart(2, '0')
  const mm = date.getMinutes().toString().padStart(2, '0')
  if (bucketSec < 60) {
    const ss = date.getSeconds().toString().padStart(2, '0')
    return `${hh}:${mm}:${ss}`
  }
  return `${hh}:${mm}`
}

import { SIDE_CHANNEL_EVENT_TYPES } from '@/components/panels/sessions/ConversationPane'

function classifyEvent(
  event: SessionEvent,
): 'text' | 'tool_use' | 'errors' | 'side' | null {
  if (SIDE_CHANNEL_EVENT_TYPES.has(event.type)) return 'side'
  const content = event.message?.content
  if (Array.isArray(content)) {
    for (const block of content as Array<Record<string, unknown>>) {
      if (block.type === 'tool_use') return 'tool_use'
      if (block.type === 'tool_result' && block.is_error === true) {
        return 'errors'
      }
    }
    return 'text'
  }
  if (typeof content === 'string' && content.length > 0) return 'text'
  return null
}

function bucketEvents(events: readonly SessionEvent[]): {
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
  for (const event of events) {
    if (event.ts_ms == null) continue
    const bucketIndex = Math.floor((event.ts_ms - firstTs) / bucketMs)
    let row = map.get(bucketIndex)
    if (!row) {
      const startMs = firstTs + bucketIndex * bucketMs
      row = {
        bucket_idx: bucketIndex,
        bucket_label: fmtBucketLabel(startMs, bucketSec),
        bucket_ms: startMs,
        bucket_seconds: bucketSec,
        start_event_idx: event.event_index,
        end_event_idx: event.event_index,
        text: 0,
        tool_use: 0,
        errors: 0,
        side: 0,
        in_tokens: 0,
        out_tokens: 0,
        cache_create: 0,
        cache_read: 0,
      }
      map.set(bucketIndex, row)
    }
    row.end_event_idx = event.event_index
    const category = classifyEvent(event)
    if (category) row[category]++
    const usage = event.message?.usage
    if (usage) {
      row.in_tokens += usage.input_tokens ?? 0
      row.out_tokens += usage.output_tokens ?? 0
      row.cache_create += usage.cache_creation_input_tokens ?? 0
      row.cache_read += usage.cache_read_input_tokens ?? 0
    }
  }

  return {
    rows: [...map.values()].sort(
      (first, second) => first.bucket_idx - second.bucket_idx,
    ),
    bucketSec,
  }
}

type MarkerCategory = 'error' | 'compaction' | 'subagent' | 'skill'

interface BrushMarker {
  category: MarkerCategory
  /** Fractional position across the session [0, 1]. */
  fraction: number
}

/**
 * Non-global so `.test()` is stateless across calls — a `/g` regex maintains
 * `lastIndex` between invocations and would skip every other match in a
 * session with many slash commands.
 */
const COMMAND_NAME_TEST = /<command-name>[^<]+<\/command-name>/u

function eventHasError(content: unknown): boolean {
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

function eventHasCommand(content: unknown): boolean {
  if (typeof content === 'string') return COMMAND_NAME_TEST.test(content)
  if (!Array.isArray(content)) return false
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'text'
    ) {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && COMMAND_NAME_TEST.test(text)) return true
    }
  }
  return false
}

function collectMarkers(events: readonly SessionEvent[]): {
  markers: BrushMarker[]
  firstTs: number
  lastTs: number
} {
  if (events.length === 0) return { markers: [], firstTs: 0, lastTs: 0 }
  // Span anchors come from the first/last *timestamped* event so a leading
  // synthetic side-channel row at ts=0 can't crush the fractional axis.
  let firstTs = Number.POSITIVE_INFINITY
  let lastTs = 0
  for (const event of events) {
    const timestamp = event.ts_ms ?? 0
    if (timestamp === 0) continue
    if (timestamp < firstTs) firstTs = timestamp
    if (timestamp > lastTs) lastTs = timestamp
  }
  if (firstTs === Number.POSITIVE_INFINITY) {
    return { markers: [], firstTs: 0, lastTs: 0 }
  }
  const span = Math.max(1, lastTs - firstTs)

  const markers: BrushMarker[] = []
  let prevUsageTotal: number | null = null

  for (const event of events) {
    const timestamp = event.ts_ms ?? 0
    if (timestamp === 0) continue
    const fraction = (timestamp - firstTs) / span
    const content = event.message?.content

    if (eventHasError(content)) markers.push({ category: 'error', fraction })

    // Subagent dispatches show up as `Task` tool_use blocks. Walk the
    // content array once to find Task / Skill tool_use names without
    // building per-event regexes.
    if (Array.isArray(content)) {
      for (const block of content) {
        const typed = block as { type?: unknown; name?: unknown }
        if (typed?.type !== 'tool_use') continue
        if (typed.name === 'Task') {
          markers.push({ category: 'subagent', fraction })
        }
        if (typed.name === 'Skill') {
          markers.push({ category: 'skill', fraction })
        }
      }
    }

    // Slash commands (`<command-name>…`) ride on the skill lane in the
    // vertical timeline; mirror that here.
    if (eventHasCommand(content)) {
      markers.push({ category: 'skill', fraction })
    }

    // Compaction: per-turn context size drop > 50K AND > 40% of prior.
    const usage = event.message?.usage
    if (usage) {
      const total =
        (usage.input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0)
      if (
        prevUsageTotal != null &&
        prevUsageTotal - total >= COMPACTION_MIN_DROP_TOKENS &&
        prevUsageTotal - total >= prevUsageTotal * COMPACTION_MIN_DROP_FRACTION
      ) {
        markers.push({ category: 'compaction', fraction })
      }
      prevUsageTotal = total
    }
  }

  return { markers, firstTs, lastTs }
}

const MARKER_COLORS: Record<MarkerCategory, string> = {
  error: 'var(--color-status-red)',
  compaction: 'var(--color-status-orange)',
  subagent: 'var(--color-status-cyan)',
  skill: 'var(--color-status-amber)',
}

/** Vertical order inside the marker strip — errors and compactions go on top
 *  so they catch the eye over the more common subagent/skill events. */
const MARKER_ROW_ORDER: MarkerCategory[] = [
  'error',
  'compaction',
  'subagent',
  'skill',
]

interface BrushEventMarkersProps {
  markers: readonly BrushMarker[]
}

/**
 * Thin SVG strip rendering colored ticks at each significant event's
 * fractional position across the session. Overlaid on top of the brush via
 * absolute positioning in the parent; `pointer-events: none` so the brush
 * underneath still receives drag/click. Marker rows stack vertically by
 * category so an overlap doesn't paint over itself.
 */
function BrushEventMarkers({
  markers,
}: BrushEventMarkersProps): React.ReactElement | null {
  if (markers.length === 0) return null
  const rowHeight = 100 / MARKER_ROW_ORDER.length
  const byCategory = new Map<MarkerCategory, BrushMarker[]>()
  for (const marker of markers) {
    const bucket = byCategory.get(marker.category) ?? []
    bucket.push(marker)
    byCategory.set(marker.category, bucket)
  }
  return (
    <svg
      role="img"
      aria-label="Significant event markers across the session timeline"
      className="pointer-events-none absolute inset-0 size-full"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
    >
      <title>Event markers</title>
      {MARKER_ROW_ORDER.map((category, rowIndex) => {
        const rowMarkers = byCategory.get(category)
        if (!rowMarkers || rowMarkers.length === 0) return null
        const yPx = rowIndex * rowHeight
        return rowMarkers.map((marker) => (
          <rect
            key={`${category}-${marker.fraction.toFixed(6)}`}
            x={Math.max(0, Math.min(100, marker.fraction * 100))}
            y={yPx}
            width={MARKER_TICK_WIDTH}
            height={rowHeight}
            fill={MARKER_COLORS[category]}
            opacity={MARKER_TICK_OPACITY}
          />
        ))
      })}
    </svg>
  )
}

/** Props for the per-session events timeline on `/sessions/$id_/events`. */
export interface TimelineProps {
  sessionId: string
  events: readonly SessionEvent[]
  brushRange: { start: number; end: number } | null
  onBrushChange: (range: { start: number; end: number } | null) => void
  mode: TimelineMode
  onModeChange: (mode: TimelineMode) => void
  onOpenAgent: (agentId: string | null) => void
}

/**
 * Bucketed session timeline with brush-to-scope. Counts/tokens modes draw a
 * stacked bar chart; lanes mode hands off to {@link SessionTimelineChart}
 * for the gantt-style agent / skill / error lane view.
 *
 * Brushing emits debounced `onBrushChange` callbacks so dragging across a
 * long session doesn't fire a re-filter + markdown re-render on every drag
 * pixel.
 */
export function Timeline({
  sessionId,
  events,
  brushRange,
  onBrushChange,
  mode,
  onModeChange,
  onOpenAgent,
}: TimelineProps): React.ReactElement | null {
  const { rows, bucketSec } = useMemo(() => bucketEvents(events), [events])
  const markerData = useMemo(() => collectMarkers(events), [events])
  const brushedTimeRange = useMemo(() => {
    if (!brushRange || events.length === 0) return null
    const startEvent = events[brushRange.start]
    const endEvent = events[brushRange.end]
    const startMs = startEvent?.ts_ms
    const endMs = endEvent?.ts_ms
    if (startMs == null || endMs == null) return null
    return { start_ms: startMs, end_ms: endMs }
  }, [brushRange, events])

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return (): void => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  if (rows.length < MIN_BUCKETS_TO_RENDER) return null

  function handleBrush(args: { startIndex?: number; endIndex?: number }): void {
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
    }, BRUSH_DEBOUNCE_MS)
  }

  // Map brushRange (event-idx space) back to bucket-idx for Brush start/end props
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
            {(['counts', 'tokens', 'lanes'] as const).map((option) => (
              <button
                type="button"
                key={option}
                onClick={(): void => onModeChange(option)}
                className={`rounded px-2 py-0.5 text-xs transition-colors ${
                  mode === option
                    ? 'bg-primary/20 text-primary'
                    : 'text-muted-foreground hover:text-muted-foreground'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span>
            {mode === 'lanes'
              ? 'click an agent lane label to open its drawer'
              : 'drag handles to scope · drag middle to pan'}
          </span>
          {mode !== 'lanes' && brushRange && (
            <button
              type="button"
              onClick={(): void => onBrushChange(null)}
              className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-border hover:text-foreground"
              title="Clear brush selection"
            >
              <RotateCcw size={10} aria-hidden />
              reset
            </button>
          )}
        </div>
      </div>
      {mode === 'lanes' ? (
        <SessionTimelineChart
          sessionId={sessionId}
          brushedRange={brushedTimeRange}
          onSelectAgent={(agentId: string | null): void => onOpenAgent(agentId)}
        />
      ) : (
        <div
          className="relative [&_.recharts-brush-traveller]:cursor-ew-resize"
          style={{ width: '100%', height: 200 }}
        >
          <ChartContainer
            config={SESSION_TIMELINE_CHART_CONFIG}
            className="h-full w-full"
          >
            <BarChart
              data={rows}
              margin={{ top: 4, right: CHART_MARGIN_RIGHT, left: 0, bottom: 0 }}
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
                width={Y_AXIS_WIDTH}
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
                height={BRUSH_HEIGHT}
                stroke="var(--primary)"
                strokeWidth={2}
                fill="var(--card)"
                travellerWidth={24}
                gap={1}
                startIndex={brushStartIdx}
                endIndex={brushEndIdx}
                onChange={handleBrush}
                // XAxis above already shows time labels; suppress the
                // brush's own to avoid double-labeling and a recharts
                // internal NaN warning when sparse formatter output meets
                // its label-measurement code.
                tickFormatter={(): string => ''}
              />
            </BarChart>
          </ChartContainer>
          {/* Event markers overlay — positioned over the brush region.
              left/right offsets match the chart's plot area so marker
              x-fractions align with the brush's data positions.
              pointer-events-none keeps the brush draggable underneath. */}
          <div
            className="pointer-events-none absolute"
            style={{
              left: Y_AXIS_WIDTH,
              right: CHART_MARGIN_RIGHT,
              bottom: 0,
              height: BRUSH_HEIGHT,
            }}
          >
            <BrushEventMarkers markers={markerData.markers} />
          </div>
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

function LegendDot({
  color,
  label,
}: {
  color: string
  label: string
}): React.ReactElement {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="inline-block size-2 rounded-sm"
        style={{ background: color }}
      />
      <span>{label}</span>
    </span>
  )
}
