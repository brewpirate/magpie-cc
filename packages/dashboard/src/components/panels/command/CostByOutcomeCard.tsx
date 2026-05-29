import type React from 'react'
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { useCostByOutcome } from '@/hooks/useQueries'
import { OUTCOME_LEGEND_COLORS } from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
import type { CostByOutcomeResponse, StandardRange } from '@/lib/schemas'

/**
 * Local alias so the component prop reads as `range: Range`; the
 * shared StandardRange in @helios/core is the source of truth for
 * the preset values.
 */
type Range = StandardRange

/**
 * Fixed outcome ordering, best-to-worst, that drives the stacking
 * order of the bars and the legend so the chart reads consistently
 * regardless of which outcomes happen to appear in a given range.
 */
const OUTCOME_ORDER = [
  'ok',
  'unfinished',
  'truncated',
  'rate_limited',
  'errored',
] as const

/**
 * Human-readable labels for each session outcome, keyed by the raw
 * outcome code, so the chart legend and tooltip render display text
 * rather than the snake_case wire values.
 */
const OUTCOME_LABEL: Record<(typeof OUTCOME_ORDER)[number], string> = {
  ok: 'OK',
  unfinished: 'Unfinished',
  truncated: 'Truncated',
  rate_limited: 'Rate limited',
  errored: 'Errored',
}

/**
 * Formats a dollar cost with precision that scales to the magnitude:
 * sub-cent values keep four decimals so they don't collapse to `$0`,
 * while larger values drop decimals for readability. Keeps tiny
 * per-session costs legible on the same axis as multi-dollar totals.
 */
function formatCost(value: number, precision = 3): string {
  if (value === 0) return '$0'
  if (value < 0.01) return `$${value.toFixed(4)}`
  if (value < 1) return `$${value.toFixed(precision)}`
  if (value < 100) return `$${value.toFixed(2)}`
  return `$${value.toFixed(0)}`
}

/** Custom Recharts tooltip for the stacked cost-by-outcome bars. */
function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number; dataKey?: string }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const total = payload.reduce(
    (sum, payloadEntry) => sum + (payloadEntry.value ?? 0),
    0,
  )
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-muted-foreground text-xs">{label}</p>
      <div className="space-y-0.5">
        {payload
          .filter((payloadEntry) => (payloadEntry.value ?? 0) > 0)
          .map((payloadEntry) => (
            <div
              key={payloadEntry.dataKey ?? payloadEntry.name}
              className="flex items-center gap-2 font-mono"
            >
              <span
                className="size-1.5 rounded-sm"
                style={{
                  background:
                    OUTCOME_LEGEND_COLORS[payloadEntry.dataKey ?? ''] ??
                    'var(--muted-foreground)',
                }}
              />
              <span className="text-muted-foreground">
                {payloadEntry.dataKey}
              </span>
              <span className="ml-auto text-foreground">
                {formatCost(payloadEntry.value ?? 0, 4)}
              </span>
            </div>
          ))}
        {total > 0 && (
          <div className="mt-1 flex border-border border-t pt-1 font-mono text-muted-foreground">
            <span>total</span>
            <span className="ml-auto text-foreground">
              {formatCost(total, 4)}
            </span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/**
 * Headline cost block rendered in {@link MagpieCard}'s actions slot.
 * The label flips between `spent` and `recorded` depending on whether
 * cost data was emitted (only `claude -p` print-mode sessions emit
 * total_cost_usd; interactive sessions don't).
 */
function CostActions({
  totalCost,
  hasCost,
}: {
  totalCost: number
  hasCost: boolean
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {formatCost(totalCost, 2)}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        {hasCost ? 'spent' : 'recorded'}
      </p>
    </div>
  )
}

/** Body for the loaded card: chart + per-outcome breakdown. */
function CostByOutcomeBody({
  data,
}: {
  data: CostByOutcomeResponse
}): React.ReactElement {
  const daily = data.daily ?? []
  const buckets = data.by_outcome ?? []
  const totalCost = buckets.reduce((sum, bucket) => sum + bucket.total_cost, 0)
  const totalSessions = buckets.reduce(
    (sum, bucket) => sum + bucket.session_count,
    0,
  )
  const hasCost = totalCost > 0
  const hasSessions = totalSessions > 0
  const sortedBuckets = [...buckets].sort(
    (first, second) => second.total_cost - first.total_cost,
  )

  if (!hasSessions) {
    return (
      <EmptyState
        message="No cost data"
        detail="Need sessions with cost_usd in this range."
      />
    )
  }
  if (!hasCost) {
    return (
      <EmptyState
        message="No session-level cost"
        detail="Only `claude -p` print-mode sessions emit total_cost_usd; interactive sessions don't. Per-call cost is still recorded in otel_events."
      />
    )
  }

  return (
    <>
      <div className="min-h-36 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={daily}
            barCategoryGap="20%"
            margin={{ top: 4, right: 4, bottom: 0, left: -16 }}
          >
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value: number | string): string =>
                formatCost(Number(value), 2)
              }
              width={48}
            />
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
              content={<ChartTooltipContent />}
            />
            {OUTCOME_ORDER.map((key) => (
              <Bar
                key={key}
                dataKey={key}
                stackId="a"
                fill={OUTCOME_LEGEND_COLORS[key]}
                radius={key === 'errored' ? [2, 2, 0, 0] : 0}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 space-y-1">
        {sortedBuckets
          .filter((bucket) => bucket.total_cost > 0)
          .map((bucket) => {
            const share = totalCost > 0 ? bucket.total_cost / totalCost : 0
            const color =
              OUTCOME_LEGEND_COLORS[bucket.outcome] ?? 'var(--muted-foreground)'
            return (
              <div
                key={bucket.outcome}
                className="flex items-center gap-2 font-mono text-xs"
              >
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-sm"
                  style={{ background: color }}
                />
                <span className="truncate text-muted-foreground">
                  {OUTCOME_LABEL[
                    bucket.outcome as (typeof OUTCOME_ORDER)[number]
                  ] ?? bucket.outcome}
                </span>
                <span className="text-muted-foreground">
                  ({bucket.session_count})
                </span>
                <div className="ml-auto flex items-center gap-2">
                  <div className="h-1 w-16 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(share * 100).toFixed(1)}%`,
                        background: color,
                      }}
                    />
                  </div>
                  <span className="w-14 text-right text-foreground">
                    {formatCost(bucket.total_cost, 4)}
                  </span>
                </div>
              </div>
            )
          })}
      </div>
    </>
  )
}

/**
 * Stacked bar chart of daily cost broken down by session outcome,
 * plus a legend with per-outcome cost, session count, and share of
 * total. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function CostByOutcomeCard(
  props: { id: string; range: Range } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, range, ...gridProps } = props
  const query = useCostByOutcome(range)
  const { data } = query

  // Pre-compute the chrome figures so subtitle + actions share the
  // same source. The subtitle differentiates "no sessions" from
  // "sessions exist but no cost", because operators dig deeper when
  // they see the latter — the empty-state body explains.
  const buckets = data?.by_outcome ?? []
  const totalCost = buckets.reduce((sum, bucket) => sum + bucket.total_cost, 0)
  const totalSessions = buckets.reduce(
    (sum, bucket) => sum + bucket.session_count,
    0,
  )
  const hasCost = totalCost > 0
  const hasSessions = totalSessions > 0

  let subtitle: string | undefined
  if (data === undefined) {
    subtitle = undefined
  } else if (hasSessions) {
    subtitle = `${totalSessions} sessions${hasCost ? '' : ' · no cost recorded'}`
  } else {
    subtitle = 'no sessions in range'
  }

  const actions =
    data !== undefined ? (
      <CostActions totalCost={totalCost} hasCost={hasCost} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Cost by Outcome"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="cost by outcome" />
        )}
      >
        {(loaded: CostByOutcomeResponse): React.ReactElement => (
          <CostByOutcomeBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
