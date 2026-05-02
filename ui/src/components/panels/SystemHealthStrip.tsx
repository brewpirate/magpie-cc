import { Skeleton } from '@/components/ui/Skeleton'
import { Tooltip } from '@/components/ui/Tooltip'
import { useSystemHealth } from '@/hooks/useQueries'

function fmtUptime(ms: number) {
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
function ageLabel(ts: string | null) {
  if (!ts) return null
  const diff = Date.now() - new Date(ts).getTime()
  if (diff < 60_000) return 'just now'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`
  return `${Math.floor(diff / 3600_000)}h ago`
}

function Pill({
  label,
  value,
  warn,
}: {
  label: string
  value: string
  warn?: boolean
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs ${warn ? 'border-status-amber/30 bg-status-amber/10 text-status-amber' : 'border-border bg-surface-2 text-text-dim'}`}
    >
      <span className="text-text-subtle">{label}</span>
      <span className={warn ? 'text-status-amber' : 'text-text'}>{value}</span>
    </div>
  )
}

export function SystemHealthStrip() {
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
  const otelWarn = otelAge !== null && otelAge > 5 * 60 * 1000

  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <Pill label="uptime" value={fmtUptime(data.uptime_ms)} />
      <Pill
        label="mem"
        value={`${data.memory_rss_mb}MB`}
        warn={data.memory_rss_mb > 500}
      />
      <Tooltip content={data.otel_last_event_at ?? 'no events yet'}>
        <Pill
          label="otel"
          value={ageLabel(data.otel_last_event_at) ?? '—'}
          warn={otelWarn}
        />
      </Tooltip>
      <Pill
        label="drops"
        value={String(data.otel_drops_total)}
        warn={data.otel_drops_total > 0}
      />
      <Tooltip content={data.tzname}>
        <Pill label="tz" value={data.tzname} />
      </Tooltip>
    </div>
  )
}
