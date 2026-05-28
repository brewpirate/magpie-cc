import type React from 'react'
import { Skeleton } from '@/components/ui/Skeleton'
import { Tooltip } from '@/components/ui/Tooltip'
import { useSystemHealth } from '@/hooks/useQueries'
import { relativeTime } from '@/lib/format'

/**
 * If the most recent OTEL event is older than this (five minutes), the strip
 * warns that telemetry ingest has likely stalled — the dashboard's data is
 * only as fresh as the last event it received.
 */
const OTEL_WARNING_THRESHOLD_MS = 5 * 60 * 1000
/**
 * Resident memory above this many megabytes flips the memory pill to the
 * warning treatment — a soft heads-up that the server process is running hot,
 * not a hard limit.
 */
const MEMORY_WARNING_THRESHOLD_MB = 500

/**
 * Formats a process uptime in milliseconds as a coarse human duration
 * (seconds, minutes, or hours+minutes) — precision an operator cares about for
 * "how long has the server been up", not exact millisecond counts.
 */
function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

/**
 * Renders how long ago the last OTEL event arrived as a relative duration,
 * capped at hours, so a stale ingest pipeline reads as "3h ago" rather than a
 * raw timestamp the operator has to subtract by hand.
 */
function formatEventAge(timestamp: string | null): string {
  return relativeTime(
    timestamp ? Date.now() - new Date(timestamp).getTime() : null,
    {
      maxUnit: 'hour',
    },
  )
}

/**
 * One labelled stat chip in the health strip. Flips to an amber warning
 * treatment when {@link isWarning} is set, so a degraded metric (stale OTEL,
 * high memory) stands out against the neutral chips around it.
 */
function Pill({
  label,
  value,
  isWarning,
}: {
  label: string
  value: string
  isWarning?: boolean
}): React.ReactElement {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs ${isWarning ? 'border-status-amber/30 bg-status-amber/10 text-status-amber' : 'border-border bg-muted text-muted-foreground'}`}
    >
      <span className="text-muted-foreground">{label}</span>
      <span className={isWarning ? 'text-status-amber' : 'text-foreground'}>
        {value}
      </span>
    </div>
  )
}

/**
 * Displays a compact strip of live system health indicators: server uptime,
 * memory RSS, last OTEL event age, dropped event count, and timezone. Polls
 * via {@link useSystemHealth} and shows skeleton placeholders while loading.
 */
export function SystemHealthStrip(): React.ReactElement | null {
  const { data, isLoading } = useSystemHealth()

  if (isLoading)
    return (
      <div className="mb-4 flex gap-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-8 w-32" />
      </div>
    )
  if (!data) return null

  const otelAge = data.otel_last_event_at
    ? Date.now() - new Date(data.otel_last_event_at).getTime()
    : null
  const otelWarn = otelAge !== null && otelAge > OTEL_WARNING_THRESHOLD_MS

  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <Pill label="uptime" value={formatUptime(data.uptime_ms)} />
      <Pill
        label="mem"
        value={`${data.memory_rss_mb}MB`}
        isWarning={data.memory_rss_mb > MEMORY_WARNING_THRESHOLD_MB}
      />
      <Tooltip content={data.otel_last_event_at ?? 'no events yet'}>
        <Pill
          label="otel"
          value={formatEventAge(data.otel_last_event_at)}
          isWarning={otelWarn}
        />
      </Tooltip>
      <Pill
        label="drops"
        value={String(data.otel_drops_total)}
        isWarning={data.otel_drops_total > 0}
      />
      <Tooltip content={data.tzname}>
        <Pill label="tz" value={data.tzname} />
      </Tooltip>
    </div>
  )
}
