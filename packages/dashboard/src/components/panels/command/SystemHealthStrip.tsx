import type React from 'react'
import { Skeleton } from '@/components/ui/Skeleton'
import { Tooltip } from '@/components/ui/Tooltip'
import { useSystemHealth } from '@/hooks/useQueries'
import { relativeTime } from '@/lib/format'

const OTEL_WARNING_THRESHOLD_MS = 5 * 60 * 1000
const MEMORY_WARNING_THRESHOLD_MB = 500

function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

function formatEventAge(timestamp: string | null): string {
  return relativeTime(
    timestamp ? Date.now() - new Date(timestamp).getTime() : null,
    {
      maxUnit: 'hour',
    },
  )
}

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
