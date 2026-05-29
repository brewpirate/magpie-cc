import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useHookActivity } from '@/hooks/useQueries'
import type { HookActivityResponse, StandardRange } from '@/lib/schemas'

/**
 * Local alias so the component prop reads as `range: Range`; the
 * shared StandardRange in @helios/core is the source of truth for
 * the preset values.
 */
type Range = StandardRange

/**
 * Display labels for the three hook OTEL event types, keyed by the
 * raw event code, so the per-event breakdown shows readable names
 * instead of the snake_case wire values.
 */
const HOOK_EVENT_LABEL: Record<string, string> = {
  registered: 'Registered',
  execution_start: 'Started',
  execution_complete: 'Completed',
}

/**
 * Maps each hook lifecycle event to a Tailwind background tone, so
 * the breakdown bars colour-code registered / started / completed
 * events consistently with their meaning (neutral, in-progress,
 * success).
 */
const HOOK_EVENT_TONE: Record<string, string> = {
  registered: 'bg-muted-foreground/60',
  execution_start: 'bg-primary/70',
  execution_complete: 'bg-status-green/70',
}

/**
 * Headline `fires` block rendered in {@link MagpieCard}'s actions
 * slot. Lives at the right of the card header so the operator's eye
 * lands on the volume first; the smaller "fires" label underneath
 * disambiguates what the number measures.
 */
function FiresActions({
  totalFires,
}: {
  totalFires: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {totalFires.toLocaleString()}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">fires</p>
    </div>
  )
}

/**
 * Body of the loaded card: per-event-type breakdown bars + optional
 * per-plugin attribution footer. Extracted so the
 * {@link MagpieQueryCard} render-prop has a clean call site and the
 * body's `response` data is non-null by the contract of the lifecycle
 * wrapper.
 */
function HookActivityBody({
  response,
}: {
  response: HookActivityResponse
}): React.ReactElement {
  const rows = response.daily ?? []
  const totalFires = response.totalFires ?? 0

  if (totalFires === 0) {
    return (
      <EmptyState
        message="No hook data"
        detail="No hook events in this range."
      />
    )
  }

  const firesByEvent = new Map<string, number>()
  for (const dailyRow of rows) {
    const key = dailyRow.hook_name ?? 'unknown'
    firesByEvent.set(key, (firesByEvent.get(key) ?? 0) + dailyRow.fires)
  }
  const sortedEvents = Array.from(firesByEvent.entries()).sort(
    ([, first], [, second]) => second - first,
  )
  const maxEvent = sortedEvents[0]?.[1] ?? 1

  const firesByPlugin = new Map<string, number>()
  for (const dailyRow of rows) {
    if (dailyRow.plugin_name) {
      firesByPlugin.set(
        dailyRow.plugin_name,
        (firesByPlugin.get(dailyRow.plugin_name) ?? 0) + dailyRow.fires,
      )
    }
  }
  const sortedPlugins = Array.from(firesByPlugin.entries()).sort(
    ([, first], [, second]) => second - first,
  )

  return (
    <>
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
            {sortedPlugins.map(([pluginName, fires]) => (
              <div
                key={pluginName}
                className="flex items-baseline justify-between font-mono text-xs"
              >
                <span
                  className="truncate text-muted-foreground"
                  title={pluginName}
                >
                  {pluginName}
                </span>
                <span className="text-foreground">{fires}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

/**
 * Command-page card showing total hook fires plus a per-event-type
 * breakdown and per-plugin attribution where available. Hook OTEL
 * events come in three flavours — registered, execution_start,
 * execution_complete — so this collapses across the date dimension
 * to show a meaningful totals view.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns the
 * chrome (title + data-derived subtitle/actions + grid span), and
 * {@link MagpieQueryCard} owns the lifecycle. The headline fires
 * block + sessions subtitle render only when totalFires > 0;
 * otherwise the body's EmptyState carries the message.
 */
export function HookActivityCard(
  props: { id: string; range: Range } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). The `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, range, ...gridProps } = props
  const query = useHookActivity(range)
  const { data: response } = query

  const totalFires = response?.totalFires ?? 0
  const uniqueSessions = response?.uniqueSessions ?? 0
  const hasMeaningfulData = response !== undefined && totalFires > 0

  // Compute the subtitle in two steps so the "has data?" decision
  // and the "do we know the session count?" decision don't nest into
  // an unreadable ternary chain. Empty states show no subtitle at
  // all; otherwise we either name the sessions count (if known) or
  // the fallback "aggregated" label.
  let subtitle: string | undefined
  if (!hasMeaningfulData) {
    subtitle = undefined
  } else if (uniqueSessions > 0) {
    const sessionsPlural = uniqueSessions === 1 ? '' : 's'
    subtitle = `${uniqueSessions} session${sessionsPlural}`
  } else {
    subtitle = 'aggregated'
  }
  const actions = hasMeaningfulData ? (
    <FiresActions totalFires={totalFires} />
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Hook Activity"
      subtitle={subtitle}
      actions={actions}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="hook activity" />
        )}
      >
        {(loaded: HookActivityResponse): React.ReactElement => (
          <HookActivityBody response={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
