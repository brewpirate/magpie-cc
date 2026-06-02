import type React from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useTokensCacheLeverage } from '@/hooks/useQueries'
import type { TokensCacheLeverageResponse, TokensQuery } from '@/lib/api'
import { fmtTokens } from '@/lib/format'
import { ratioTone } from '@/lib/tone'

/**
 * Trims an ISO timestamp into a compact axis label, dropping the year
 * always and the time when the data is day-bucketed, so the x-axis
 * stays readable at either resolution.
 */
function fmtTs(timestamp: string, bucket: 'hour' | 'day'): string {
  return bucket === 'hour' ? timestamp.slice(5, 16) : timestamp.slice(5)
}

/** The cache hit-rate (percent) we aim for; drawn as a reference line on the chart so buckets falling below it are visible at a glance. */
const TARGET_HIT_RATE = 70

/**
 * One plotted point in the cache-leverage timeline — the per-bucket
 * hit rate, billable tokens, and a spike flag the chart uses to
 * highlight anomalous buckets (cache_create much higher than the
 * rolling baseline).
 */
interface ChartPoint {
  timestamp: string
  rate: number
  billable: number
  is_spike: boolean
}

/**
 * Picks the status color for a cache hit-rate so higher rates read
 * greener; thin wrapper over {@link ratioTone} that handles this
 * panel's 0–100 scale.
 */
function hitRateTone(rate: number): string {
  // `rate` here is on a 0–100 scale; {@link ratioTone} expects 0–1.
  return ratioTone(rate / 100)
}

/**
 * Hover card for the cache-leverage chart — shows one bucket's cache
 * hit rate (toned via {@link hitRateTone}) alongside billable tokens,
 * and flags spike buckets so an operator can tell whether a cost bump
 * came from a cache miss.
 */
function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ payload?: ChartPoint }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-muted-foreground text-xs">
        {label}
        {point.is_spike && (
          <span className="ml-2 rounded-sm bg-status-amber/15 px-1.5 py-0.5 text-status-amber">
            spike
          </span>
        )}
      </p>
      <div className="space-y-0.5 font-mono">
        <div className="flex items-center gap-2">
          <span className="size-1.5 rounded-sm bg-status-green" />
          <span className="text-muted-foreground">Hit rate</span>
          <span className={mergeClassNames('ml-auto', hitRateTone(point.rate))}>
            {point.rate.toFixed(2)}%
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="size-1.5 rounded-sm"
            style={{ background: 'var(--accent)' }}
          />
          <span className="text-muted-foreground">Billable</span>
          <span className="ml-auto text-foreground">
            {fmtTokens(point.billable)}
          </span>
        </div>
      </div>
    </ChartTooltip>
  )
}

/**
 * Folds the cache-leverage response into chart points + aggregate
 * metrics. Extracted so the body and chrome share one computation.
 */
function foldCacheLeverage(data: TokensCacheLeverageResponse): {
  chartData: ChartPoint[]
  avgHitRate: number
  totalBillable: number
  peak: ChartPoint | null
  worst: ChartPoint | null
  spikeTimestamps: string[]
} {
  const spikeSet = new Set(data.create_spikes.map((spike) => spike.bucketStart))
  const chartData: ChartPoint[] = data.points
    .filter((point) => point.hit_rate != null)
    .map((point) => ({
      timestamp: fmtTs(point.bucketStart, data.bucket),
      rate: (point.hit_rate as number) * 100,
      billable: point.billable,
      is_spike: spikeSet.has(point.bucketStart),
    }))
  const avgHitRate =
    chartData.length > 0
      ? chartData.reduce((sum, point) => sum + point.rate, 0) / chartData.length
      : 0
  const totalBillable = chartData.reduce(
    (sum, point) => sum + point.billable,
    0,
  )
  const peak =
    chartData.length > 0
      ? chartData.reduce((max, point) =>
          point.billable > max.billable ? point : max,
        )
      : null
  const worst =
    chartData.length > 0
      ? chartData.reduce((min, point) => (point.rate < min.rate ? point : min))
      : null
  const spikeTimestamps = data.create_spikes.map((spike) =>
    fmtTs(spike.bucketStart, data.bucket),
  )
  return { chartData, avgHitRate, totalBillable, peak, worst, spikeTimestamps }
}

/** Headline avg-hit-rate block rendered in {@link MagpieCard}'s actions slot. */
function HitRateActions({
  avgHitRate,
}: {
  avgHitRate: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={mergeClassNames(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          hitRateTone(avgHitRate),
        )}
      >
        {avgHitRate.toFixed(1)}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        avg hit rate
      </p>
    </div>
  )
}

/** Body of the loaded card: legend strip + composed chart + per-spike footer. */
function CacheLeverageBody({
  data,
}: {
  data: TokensCacheLeverageResponse
}): React.ReactElement {
  const { chartData, totalBillable, peak, worst, spikeTimestamps } =
    foldCacheLeverage(data)
  if (chartData.length === 0) {
    return <EmptyState message="No cache-leverage data in this window" />
  }
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
        <div className="flex items-center gap-1.5">
          <span
            className="size-2 rounded-sm"
            style={{ background: 'var(--accent)' }}
            aria-hidden
          />
          <span className="text-muted-foreground">Billable</span>
          <span className="text-foreground">{fmtTokens(totalBillable)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-status-green" aria-hidden />
          <span className="text-muted-foreground">Hit rate</span>
          <span className="text-foreground">range</span>
          <span className={hitRateTone(worst?.rate ?? 0)}>
            {worst ? `${worst.rate.toFixed(1)}%` : '—'}
          </span>
          <span className="text-muted-foreground">–</span>
          <span className="text-foreground">100%</span>
        </div>
      </div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
          >
            <defs>
              <linearGradient
                id="cache-leverage-bar"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.6} />
                <stop
                  offset="100%"
                  stopColor="var(--accent)"
                  stopOpacity={0.1}
                />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="var(--border)"
              strokeOpacity={0.5}
            />
            <XAxis
              dataKey="timestamp"
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              yAxisId="rate"
              tickFormatter={(value: number): string => `${value.toFixed(0)}%`}
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              width={40}
              domain={[0, 100]}
            />
            <YAxis
              yAxisId="bill"
              orientation="right"
              tickFormatter={fmtTokens}
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              width={50}
            />
            <ReferenceLine
              yAxisId="rate"
              y={TARGET_HIT_RATE}
              stroke="var(--muted-foreground)"
              strokeDasharray="2 3"
              strokeOpacity={0.5}
              label={{
                value: '70% target',
                position: 'insideTopLeft',
                fill: 'var(--muted-foreground)',
                fontSize: 9,
              }}
            />
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
              content={<CustomTooltip />}
            />
            <Bar
              yAxisId="bill"
              dataKey="billable"
              fill="url(#cache-leverage-bar)"
              stroke="var(--accent)"
              strokeWidth={0.5}
              radius={[2, 2, 0, 0]}
              isAnimationActive={false}
            />
            <Line
              yAxisId="rate"
              type="monotone"
              dataKey="rate"
              stroke="var(--color-status-green)"
              strokeWidth={1.75}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {(peak || spikeTimestamps.length > 0) && (
        <div className="mt-3 space-y-1 border-border border-t pt-3 font-mono text-xs">
          {peak && (
            <div className="flex items-baseline justify-between">
              <span className="text-muted-foreground uppercase tracking-wider">
                Peak billable
              </span>
              <span className="text-foreground tabular-nums">
                {fmtTokens(peak.billable)}
                <span className="ml-2 text-muted-foreground">
                  {peak.timestamp}
                </span>
              </span>
            </div>
          )}
          {spikeTimestamps.length > 0 && (
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted-foreground uppercase tracking-wider">
                Create spikes
              </span>
              <span className="truncate text-status-amber">
                {spikeTimestamps.slice(0, 5).join(', ')}
                {spikeTimestamps.length > 5 &&
                  ` +${spikeTimestamps.length - 5} more`}
              </span>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/**
 * Tokens-page panel showing prompt-cache hit ratio over the selected
 * range. Pairs with {@link EffectiveVsRawPanel} to visualise cache
 * savings. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function CacheLeveragePanel(
  props: { id: string; query: TokensQuery } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, query: tokensQuery, ...gridProps } = props
  const query = useTokensCacheLeverage(tokensQuery)
  const { data } = query

  // Compute the chrome's headline % from the data once it lands.
  // `null` when loading so chrome doesn't show stale numbers.
  // Plain let/if rather than an IIFE-in-ternary so the branch reads
  // without reasoning (the-posture rule 4).
  const spikeCount = data?.create_spikes.length ?? 0
  let actions: React.ReactElement | null = null
  if (data !== undefined) {
    const { avgHitRate } = foldCacheLeverage(data)
    actions = <HitRateActions avgHitRate={avgHitRate} />
  }

  const subtitle =
    `Hit rate = cache_read / (cache_read + input) · spikes = cache_create >3× median` +
    (spikeCount > 0
      ? ` · ${spikeCount} spike${spikeCount === 1 ? '' : 's'}`
      : '')

  return (
    <MagpieCard
      id={id}
      title="Cache leverage"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={6}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="cache leverage">
        {(loaded: TokensCacheLeverageResponse): React.ReactElement => (
          <CacheLeverageBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
