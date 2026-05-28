import type React from 'react'
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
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
 * Command-page card surfacing prompt-cache hit ratio over the selected
 * range. High cache use signals the agent is reusing context across
 * turns; low / dropping use signals cache invalidation or context churn.
 */
export function CacheEfficiencyCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data: cache, isLoading } = useCacheEfficiency(range)
  const { data: regression } = useCacheRegression()
  if (isLoading) return <SkeletonCard />
  if (!cache || cache.daily.length === 0) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader className="mb-3">
          <CardTitle>Cache Efficiency</CardTitle>
        </CardHeader>
        <EmptyState
          message="No cache data"
          detail="Need billable_tokens in this range."
        />
      </Card>
    )
  }
  const hitPct = Math.round(cache.hit_rate * 100)
  const billable = cache.billable_tokens
  const best = cache.daily.reduce((max, row) =>
    row.hit_rate > max.hit_rate ? row : max,
  )
  const worst = cache.daily.reduce((min, row) =>
    row.hit_rate < min.hit_rate ? row : min,
  )
  const showRegression =
    regression != null &&
    !regression.low_sample &&
    Number.isFinite(regression.delta_pct)
  const deltaPp = regression?.delta_pct ?? 0
  const deltaSign = deltaPp >= 0 ? '+' : ''
  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Cache Efficiency</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              {fmtBigInt(billable)} billable tokens
              {cache.low_sample && (
                <span className="ml-1 text-status-amber">· low sample</span>
              )}
            </p>
          </div>
          <div className="text-right">
            <p
              className={cn(
                'font-bold font-mono text-3xl tabular-nums leading-none',
                ratioTone(cache.hit_rate),
              )}
            >
              {hitPct}
              <span className="text-muted-foreground text-xl">%</span>
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              hit rate
            </p>
          </div>
        </div>
      </CardHeader>

      <div className="min-h-20 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={cache.daily}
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
    </Card>
  )
}
