import type React from 'react'
import { BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  OutcomeChartTooltip,
  outcomeStackBars,
} from '@/components/charts/OutcomesBarChart'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import { useCostByOutcome } from '@/hooks/useQueries'
import {
  OUTCOME_LABEL,
  OUTCOME_LEGEND_COLORS,
  type OUTCOME_ORDER,
} from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
import type { CostByOutcomeResponse } from '@/lib/schemas'

/**
 * One outcome bucket as returned by `api.costByOutcome`: an outcome code with
 * its summed cost and session count. Used by {@link foldCostBuckets} so the
 * body and chrome share one summing pass.
 */
interface CostOutcomeBucket {
  outcome: string
  total_cost: number
  session_count: number
}

/**
 * Sums the per-outcome cost buckets into the grand totals the body and chrome
 * both need. Extracted because the body and the wrapper ran the same two
 * reduces over `by_outcome` — a single source keeps the chrome subtitle and
 * the body's share math consistent.
 *
 * @param buckets - Per-outcome cost buckets, or an empty list
 * @returns The summed cost and session count across all buckets
 */
function foldCostBuckets(buckets: readonly CostOutcomeBucket[]): {
  totalCost: number
  totalSessions: number
} {
  const totalCost = buckets.reduce((sum, bucket) => sum + bucket.total_cost, 0)
  const totalSessions = buckets.reduce(
    (sum, bucket) => sum + bucket.session_count,
    0,
  )
  return { totalCost, totalSessions }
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
  const { totalCost, totalSessions } = foldCostBuckets(buckets)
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
              content={
                <OutcomeChartTooltip
                  formatValue={(value: number) => formatCost(value, 4)}
                />
              }
            />
            {outcomeStackBars()}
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
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, ...gridProps } = props
  // Active window from page context (uniform card-library signature,
  // #338 Slice 1) — the card always renders inside a <PageProvider>.
  const { range } = usePageContext()
  const query = useCostByOutcome(range)
  const { data } = query

  // Pre-compute the chrome figures so subtitle + actions share the
  // same source. The subtitle differentiates "no sessions" from
  // "sessions exist but no cost", because operators dig deeper when
  // they see the latter — the empty-state body explains.
  const buckets = data?.by_outcome ?? []
  const { totalCost, totalSessions } = foldCostBuckets(buckets)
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
      defaultColSpan={6}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="cost by outcome">
        {(loaded: CostByOutcomeResponse): React.ReactElement => (
          <CostByOutcomeBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
