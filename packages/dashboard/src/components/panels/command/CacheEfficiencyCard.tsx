import type React from 'react'
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useCacheEfficiency, useCacheRegression } from '@/hooks/useQueries'
import { fmtBigInt, formatShortDate } from '@/lib/format'
import type {
  StandardRange,
  CacheRegressionResponse,
  CacheResponse,
} from '@/lib/schemas'
import { ratioTone } from '@/lib/tone'

/** Local alias for the shared {@link StandardRange} preset union; lets this card refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. */
type Range = StandardRange

/**
 * Row type for the spark tooltip — picked off `CacheResponse['daily']`
 * element so any schema drift surfaces at compile time.
 */
type CacheDailyRow = CacheResponse['daily'][number]

/** The cache hit-rate (0–1) we aim for; drawn as a reference line on the sparkline so days falling below it stand out. */
const TARGET_HIT_RATE = 0.7

/** Text-color token per regression severity, so a detected drop in cache efficiency renders in a color matching how alarming it is (green/amber/red). */
const REGRESSION_TONE: Record<CacheRegressionResponse['severity'], string> = {
  ok: 'text-status-green',
  warn: 'text-status-amber',
  alert: 'text-status-red',
}

/** Hover card for a point on the cache-efficiency sparkline: surfaces that day's cache hit rate and token figures so an operator can read the day behind a dip in the trend line. */
function SparkTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: CacheDailyRow }>
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <ChartTooltip>
      <p className="font-mono text-muted-foreground text-xs">
        {formatShortDate(row.date)}
      </p>
      <div className="mt-1 flex items-baseline gap-2 font-mono">
        <span className={ratioTone(row.hit_rate)}>
          {(row.hit_rate * 100).toFixed(1)}%
        </span>
        <span className="text-muted-foreground text-xs">
          {fmtBigInt(row.billable_tokens)} tokens
        </span>
      </div>
    </ChartTooltip>
  )
}

/**
 * Headline percentage block rendered in {@link MagpieCard}'s actions slot.
 * Lives at the right of the card header so the operator's eye lands on
 * the hit-rate first; the smaller "hit rate" label underneath disambiguates
 * what the percentage measures.
 */
function HitRateActions({ hitRate }: { hitRate: number }): React.ReactElement {
  const hitPct = Math.round(hitRate * 100)
  return (
    <div className="text-right">
      <p
        className={cn(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          ratioTone(hitRate),
        )}
      >
        {hitPct}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">hit rate</p>
    </div>
  )
}

/**
 * Body of the loaded card: sparkline + best/worst row + optional
 * regression-vs-trailing-median footer. Extracted as its own component
 * so the {@link MagpieQueryCard} render-prop has a clean call site and
 * the body's data is non-null by the contract of the lifecycle wrapper.
 */
function CacheEfficiencyBody({
  data,
}: {
  data: CacheResponse
}): React.ReactElement {
  // The secondary regression query is non-blocking: its absence shouldn't
  // gate the sparkline. Call it inside the body where the primary data is
  // already resolved; the regression footer renders conditionally below.
  const { data: regression } = useCacheRegression()
  if (data.daily.length === 0) {
    return (
      <EmptyState
        message="No cache data"
        detail="Need billable_tokens in this range."
      />
    )
  }
  const best = data.daily.reduce((max, row) =>
    row.hit_rate > max.hit_rate ? row : max,
  )
  const worst = data.daily.reduce((min, row) =>
    row.hit_rate < min.hit_rate ? row : min,
  )
  const showRegression =
    regression != null &&
    !regression.low_sample &&
    Number.isFinite(regression.delta_pct)
  const deltaPp = regression?.delta_pct ?? 0
  const deltaSign = deltaPp >= 0 ? '+' : ''
  return (
    <>
      <div className="min-h-20 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data.daily}
            margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          >
            <defs>
              <linearGradient id="cache-fill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--color-status-green)"
                  stopOpacity={0.4}
                />
                <stop
                  offset="100%"
                  stopColor="var(--color-status-green)"
                  stopOpacity={0}
                />
              </linearGradient>
            </defs>
            <ReferenceLine
              y={TARGET_HIT_RATE}
              stroke="var(--muted-foreground)"
              strokeDasharray="2 3"
              strokeOpacity={0.6}
            />
            <Tooltip
              cursor={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.3 }}
              content={<SparkTooltip />}
            />
            <Area
              type="monotone"
              dataKey="hit_rate"
              stroke="var(--color-status-green)"
              strokeWidth={1.75}
              fill="url(#cache-fill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs">
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground uppercase tracking-wider">
            Best
          </span>
          <span className="text-foreground tabular-nums">
            {(best.hit_rate * 100).toFixed(1)}%
            <span className="ml-1 text-muted-foreground">
              {formatShortDate(best.date)}
            </span>
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground uppercase tracking-wider">
            Worst
          </span>
          <span className="text-foreground tabular-nums">
            {(worst.hit_rate * 100).toFixed(1)}%
            <span className="ml-1 text-muted-foreground">
              {formatShortDate(worst.date)}
            </span>
          </span>
        </div>
      </div>

      {showRegression && (
        <div className="mt-2 flex items-baseline justify-between border-border border-t pt-2 font-mono text-xs">
          <span className="text-muted-foreground uppercase tracking-wider">
            vs trailing median
          </span>
          <span
            className={cn(
              'tabular-nums',
              REGRESSION_TONE[regression.severity] ?? 'text-foreground',
            )}
          >
            {deltaSign}
            {deltaPp.toFixed(2)}pp
            {regression.regression_start_date && (
              <span className="ml-1 text-muted-foreground">
                since {formatShortDate(regression.regression_start_date)}
              </span>
            )}
          </span>
        </div>
      )}
    </>
  )
}

/**
 * Command-page card surfacing prompt-cache hit ratio over the selected
 * range. High cache use signals the agent is reusing context across
 * turns; low / dropping use signals cache invalidation or context churn.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns the chrome
 * (title + data-derived subtitle/actions + grid span), and
 * {@link MagpieQueryCard} owns the lifecycle (skeleton / error / empty
 * / loaded). The primary hook is called once at panel scope so both
 * layers consume the same `UseQueryResult`.
 */
export function CacheEfficiencyCard(
  props: { id: string; range: Range } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). The `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id` — a wrapper component whose render
  // returns `<MagpieCard id="..." ...>` is opaque to the grid's
  // children scan, so the id MUST be set on the wrapper's boundary.
  const { id, range, ...gridProps } = props
  const query = useCacheEfficiency(range)
  const { data } = query
  // Derive the header chrome from the same `data` the body will see.
  // While loading or after error, `data` is undefined; we let the
  // subtitle and actions slots stay empty in those states so the
  // header doesn't show stale text alongside a SkeletonCard.
  const subtitle =
    data !== undefined
      ? `${fmtBigInt(data.billable_tokens)} billable tokens${
          data.low_sample ? ' · low sample' : ''
        }`
      : undefined
  const actions =
    data !== undefined ? <HitRateActions hitRate={data.hit_rate} /> : null
  return (
    <MagpieCard
      id={id}
      title="Cache Efficiency"
      subtitle={subtitle}
      actions={actions}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="cache efficiency" />
        )}
      >
        {(loaded: CacheResponse): React.ReactElement => (
          <CacheEfficiencyBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
