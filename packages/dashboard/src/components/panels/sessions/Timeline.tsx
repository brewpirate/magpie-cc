import { useEffect, useMemo, useRef } from 'react'
import { Bar, BarChart, Brush, XAxis, YAxis } from 'recharts'
import { SessionTimelineChart } from '@/components/panels/command/SessionTimelineChart'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { SESSION_TIMELINE_CHART_CONFIG } from '@/lib/chartConfigs'
import type { SessionEvent } from '@/lib/api'

const MIN_BUCKETS_TO_RENDER = 2
const BRUSH_DEBOUNCE_MS = 180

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
    const idx = Math.floor((event.ts_ms - firstTs) / bucketMs)
    let row = map.get(idx)
    if (!row) {
      const startMs = firstTs + idx * bucketMs
      row = {
        bucket_idx: idx,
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
      map.set(idx, row)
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
    rows: [...map.values()].sort((a, b) => a.bucket_idx - b.bucket_idx),
    bucketSec,
  }
}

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
}: TimelineProps) {
  const { rows, bucketSec } = useMemo(() => bucketEvents(events), [events])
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
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  if (rows.length < MIN_BUCKETS_TO_RENDER) return null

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
                onClick={() => onModeChange(option)}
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
        className="inline-block size-2 rounded-sm"
        style={{ background: color }}
      />
      <span>{label}</span>
    </span>
  )
}
