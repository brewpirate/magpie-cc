import type React from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useTokensTimeline } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtTokens } from '@/lib/format'

/**
 * Trims an ISO timestamp to the X-axis tick label. Drops the year always, and
 * keeps the time-of-day only for hour buckets — day buckets need just the date.
 */
function fmtTs(timestamp: string, bucket: 'hour' | 'day'): string {
  if (bucket === 'hour') return timestamp.slice(5, 16)
  return timestamp.slice(5)
}

/**
 * The four stacked token series in render (and legend) order, each with its
 * display label, design-token color, and gradient id. Single source of truth:
 * the chart areas, legend, tooltip, and totals all iterate this array so they
 * never drift apart.
 */
const SERIES = [
  {
    key: 'cache_read',
    label: 'Cache read',
    color: 'var(--accent)',
    gradientId: 'token-cache-read',
  },
  {
    key: 'cache_create',
    label: 'Cache create',
    color: 'var(--color-status-green)',
    gradientId: 'token-cache-create',
  },
  {
    key: 'input',
    label: 'Input',
    color: 'var(--primary)',
    gradientId: 'token-input',
  },
  {
    key: 'output',
    label: 'Output',
    color: 'var(--secondary)',
    gradientId: 'token-output',
  },
] as const

/** The token-category keys derived from {@link SERIES} — keeps the per-series totals map keyed to exactly the rendered areas. */
type SeriesKey = (typeof SERIES)[number]['key']

/**
 * One bucket on the burn timeline after the raw timeline points have been
 * folded into chart-ready shape: each token category plus the derived `total`
 * the tooltip and headline display.
 */
interface ChartPoint {
  ts: string
  input: number
  output: number
  cache_read: number
  cache_create: number
  cost_usd: number
  total: number
}

/**
 * Hover card for the burn timeline. Lists each token series (skipping zero
 * rows) and a per-bucket total plus cost, so the operator can read the exact
 * split at the hovered bucket rather than eyeballing the stacked areas.
 */
function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ payload?: ChartPoint; dataKey?: string; value?: number }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <ChartTooltip>
      <p className="mb-1.5 font-mono text-muted-foreground text-xs">{label}</p>
      <div className="space-y-0.5">
        {SERIES.map((series) => {
          const value = point[series.key]
          if (value === 0) return null
          return (
            <div key={series.key} className="flex items-center gap-2 font-mono">
              <span
                className="size-1.5 rounded-sm"
                style={{ background: series.color }}
              />
              <span className="text-muted-foreground">{series.label}</span>
              <span className="ml-auto text-foreground">
                {fmtTokens(value)}
              </span>
            </div>
          )
        })}
        <div className="mt-1 flex items-baseline border-border border-t pt-1 font-mono text-xs">
          <span className="text-muted-foreground uppercase tracking-wider">
            Total
          </span>
          <span className="ml-auto text-foreground text-xs">
            {fmtTokens(point.total)}
          </span>
        </div>
        {point.cost_usd > 0 && (
          <div className="flex items-baseline font-mono text-xs">
            <span className="text-muted-foreground uppercase tracking-wider">
              Cost
            </span>
            <span className="ml-auto text-foreground">
              ${point.cost_usd.toFixed(4)}
            </span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/** Tokens-page main chart — stacked area of input/output/cache tokens per bucket over the selected range. Bucket width follows the range (hour ≤ 7d, day > 7d). */
export function TokensTimeline({
  query,
}: {
  query: TokensQuery
}): React.ReactElement | null {
  const { data, isLoading, isError, error } = useTokensTimeline(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="timeline" />
  if (!data) return null

  const chartData: ChartPoint[] = data.points.map((point) => {
    const input = point.input ?? 0
    const output = point.output ?? 0
    const cacheRead = point.cache_read ?? 0
    const cacheCreate = point.cache_create ?? 0
    return {
      ts: fmtTs(point.ts, data.bucket),
      input,
      output,
      cache_read: cacheRead,
      cache_create: cacheCreate,
      cost_usd: point.cost_usd ?? 0,
      total: input + output + cacheRead + cacheCreate,
    }
  })

  const totals = SERIES.reduce(
    (accumulator, series) => {
      accumulator[series.key] = chartData.reduce(
        (sum, point) => sum + point[series.key],
        0,
      )
      return accumulator
    },
    {} as Record<SeriesKey, number>,
  )
  const grandTotal = SERIES.reduce((sum, series) => sum + totals[series.key], 0)

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <CardTitle>Burn timeline</CardTitle>
            <CardDescription className="mt-0.5">
              Input + output + cache (raw). KPI strip's "effective" excludes
              cache reads; here we keep them so cache traffic spikes stay
              visible.
              {data.source === 'sessions' && (
                <span className="ml-1 text-status-amber">
                  · sessions data (no OTEL events found — enable{' '}
                  <span className="font-mono">CLAUDE_OTEL_ENABLED=1</span> for
                  per-call granularity)
                </span>
              )}
            </CardDescription>
          </div>
          <div className="flex items-baseline gap-3">
            <div className="text-right">
              <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
                {fmtTokens(grandTotal)}
              </p>
              <p className="mt-0.5 font-mono text-muted-foreground text-xs">
                {data.bucket === 'hour' ? 'hourly' : 'daily'} ·{' '}
                {chartData.length} buckets
              </p>
            </div>
          </div>
        </div>
        {grandTotal > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            {SERIES.map((series) => {
              const value = totals[series.key]
              if (value === 0) return null
              const share = (value / grandTotal) * 100
              return (
                <div
                  key={series.key}
                  className="flex items-center gap-1.5 font-mono text-xs"
                >
                  <span
                    aria-hidden
                    className="size-2 rounded-sm"
                    style={{ background: series.color }}
                  />
                  <span className="text-muted-foreground">{series.label}</span>
                  <span className="text-foreground">{fmtTokens(value)}</span>
                  <span className="text-muted-foreground">
                    {share.toFixed(0)}%
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </CardHeader>
      {chartData.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-muted-foreground text-sm">
          No data in this window
        </div>
      ) : (
        <div className={cn('h-72 w-full')}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            >
              <defs>
                {SERIES.map((series) => (
                  <linearGradient
                    key={series.gradientId}
                    id={series.gradientId}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor={series.color}
                      stopOpacity={0.55}
                    />
                    <stop
                      offset="100%"
                      stopColor={series.color}
                      stopOpacity={0}
                    />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border)"
                strokeOpacity={0.5}
              />
              <XAxis
                dataKey="ts"
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={fmtTokens}
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                width={50}
              />
              <Tooltip
                cursor={{
                  stroke: 'var(--muted-foreground)',
                  strokeOpacity: 0.3,
                }}
                content={<CustomTooltip />}
              />
              {SERIES.map((series) => (
                <Area
                  key={series.key}
                  type="monotone"
                  dataKey={series.key}
                  stackId="tokens"
                  stroke={series.color}
                  strokeWidth={1.5}
                  fill={`url(#${series.gradientId})`}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}
