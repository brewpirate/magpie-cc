import type React from 'react'
import type { StandardRange } from '@/lib/schemas'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useHookActivity } from '@/hooks/useQueries'

/**
 * Local alias so the component prop reads as `range: Range`; the shared
 * StandardRange in @helios/core is the source of truth for the preset values.
 */
type Range = StandardRange

/**
 * Display labels for the three hook OTEL event types, keyed by the raw event
 * code, so the per-event breakdown shows readable names instead of the
 * snake_case wire values.
 */
const HOOK_EVENT_LABEL: Record<string, string> = {
  registered: 'Registered',
  execution_start: 'Started',
  execution_complete: 'Completed',
}

/**
 * Maps each hook lifecycle event to a Tailwind background tone, so the
 * breakdown bars colour-code registered / started / completed events
 * consistently with their meaning (neutral, in-progress, success).
 */
const HOOK_EVENT_TONE: Record<string, string> = {
  registered: 'bg-muted-foreground/60',
  execution_start: 'bg-primary/70',
  execution_complete: 'bg-status-green/70',
}

/**
 * Shows total hook fires plus a per-event-type breakdown and per-plugin
 * attribution where available. Hook OTEL events come in three flavours —
 * registered, execution_start, execution_complete — so this collapses
 * across the date dimension to show a meaningful totals view.
 */
export function HookActivityCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data: response, isLoading } = useHookActivity(range)
  if (isLoading) return <SkeletonCard />
  const rows = response?.daily ?? []
  const totalFires = response?.totalFires ?? 0
  const uniqueSessions = response?.uniqueSessions ?? 0

  if (totalFires === 0) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader className="mb-3">
          <CardTitle>Hook Activity</CardTitle>
        </CardHeader>
        <EmptyState
          message="No hook data"
          detail="No hook events in this range."
        />
      </Card>
    )
  }

  const byEvent = new Map<string, number>()
  for (const row of rows) {
    const key = row.hook_name ?? 'unknown'
    byEvent.set(key, (byEvent.get(key) ?? 0) + row.fires)
  }
  const sortedEvents = Array.from(byEvent.entries()).sort(
    ([, first], [, second]) => second - first,
  )
  const maxEvent = sortedEvents[0]?.[1] ?? 1

  const byPlugin = new Map<string, number>()
  for (const row of rows) {
    if (row.plugin_name) {
      byPlugin.set(
        row.plugin_name,
        (byPlugin.get(row.plugin_name) ?? 0) + row.fires,
      )
    }
  }
  const sortedPlugins = Array.from(byPlugin.entries()).sort(
    ([, first], [, second]) => second - first,
  )

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Hook Activity</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              {uniqueSessions > 0
                ? `${uniqueSessions} session${uniqueSessions === 1 ? '' : 's'}`
                : 'aggregated'}
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {totalFires.toLocaleString()}
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              fires
            </p>
          </div>
        </div>
      </CardHeader>

      <div className="space-y-2">
        {sortedEvents.map(([eventName, fires]) => {
          const share = (fires / totalFires) * 100
          const barWidth = (fires / maxEvent) * 100
          const tone = HOOK_EVENT_TONE[eventName] ?? 'bg-muted-foreground/60'
          const label = HOOK_EVENT_LABEL[eventName] ?? eventName
          return (
            <div key={eventName} className="space-y-1">
              <div className="flex items-baseline justify-between font-mono text-xs">
                <span className="text-foreground">{label}</span>
                <span className="text-muted-foreground">
                  <span className="text-foreground">{fires}</span>
                  <span className="ml-2 text-xs">{share.toFixed(0)}%</span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full ${tone}`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      {sortedPlugins.length > 0 && (
        <div className="mt-4 border-border border-t pt-3">
          <p className="kicker mb-2">By plugin</p>
          <div className="space-y-1">
            {sortedPlugins.map(([name, fires]) => (
              <div
                key={name}
                className="flex items-baseline justify-between font-mono text-xs"
              >
                <span className="truncate text-muted-foreground" title={name}>
                  {name}
                </span>
                <span className="text-foreground">{fires}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}
