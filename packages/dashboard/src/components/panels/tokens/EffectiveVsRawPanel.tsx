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
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensTimeline } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtTokens } from '@/lib/format'
import { ratioTone } from '@/lib/tone'

/** Trims an ISO timestamp into a compact axis label, dropping the year always and the time when the data is day-bucketed, so the x-axis stays readable at either resolution. */
function fmtTs(timestamp: string, bucket: 'hour' | 'day'): string {
  return bucket === 'hour' ? timestamp.slice(5, 16) : timestamp.slice(5)
}

/** One plotted point in the effective-vs-raw timeline — the per-bucket token figures and pre-computed savings percentage the chart and {@link CustomTooltip} render. */
interface ChartPoint {
  ts: string
  effective: number
  cache_read: number
  total: number
  savings_pct: number
}

/** Hover card for the effective-vs-raw area chart: breaks one time bucket into effective tokens, cache savings, raw total and the saved percentage so an operator can read exactly what the cache bought at that moment. */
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
      <p className="mb-1 font-mono text-muted-foreground text-xs">{label}</p>
      <div className="space-y-0.5 font-mono">
        <div className="flex items-center gap-2">
          <span className="size-1.5 rounded-sm bg-secondary" />
          <span className="text-muted-foreground">Effective</span>
          <span className="ml-auto text-foreground">
            {fmtTokens(point.effective)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="size-1.5 rounded-sm"
            style={{ background: 'var(--accent)' }}
          />
          <span className="text-muted-foreground">Cache savings</span>
          <span className="ml-auto text-foreground">
            {fmtTokens(point.cache_read)}
          </span>
        </div>
        <div className="mt-1 flex items-baseline border-border border-t pt-1 text-xs">
          <span className="text-muted-foreground uppercase tracking-wider">
            Raw total
          </span>
          <span className="ml-auto text-foreground text-xs">
            {fmtTokens(point.total)}
          </span>
        </div>
        {point.total > 0 && (
          <div className="flex items-baseline text-xs">
            <span className="text-muted-foreground uppercase tracking-wider">
              Saved
            </span>
            <span className="ml-auto text-status-green">
              {point.savings_pct.toFixed(1)}%
            </span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/** Picks the status color for a cache-savings percentage so bigger savings read greener; thin wrapper over {@link ratioTone} that handles this panel's 0–100 scale. */
// `pct` here is on a 0–100 scale; {@link ratioTone} expects 0–1.
function savingsTone(pct: number): string {
  return ratioTone(pct / 100)
}

/** Tokens-page panel comparing "raw tokens charged" vs "effective tokens" (raw minus cache reads). Quantifies the prompt-cache savings as concrete tokens, not just a ratio. */
export function EffectiveVsRawPanel({
  query,
}: {
  query: TokensQuery
}): React.ReactElement | null {
  const { data, isLoading, isError, error } = useTokensTimeline(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="effective vs raw" />
  if (!data) return null

  const chartData: ChartPoint[] = data.points.map((point) => {
    const cacheRead = point.cache_read ?? 0
    const effective =
      (point.input ?? 0) + (point.output ?? 0) + (point.cache_create ?? 0)
    const total = effective + cacheRead
    const savingsPct = total > 0 ? (cacheRead / total) * 100 : 0
    return {
      ts: fmtTs(point.ts, data.bucket),
      effective,
      cache_read: cacheRead,
      total,
      savings_pct: savingsPct,
    }
  })

  const totalEffective = chartData.reduce(
    (sum, point) => sum + point.effective,
    0,
  )
  const totalCacheRead = chartData.reduce(
    (sum, point) => sum + point.cache_read,
    0,
  )
  const totalRaw = totalEffective + totalCacheRead
  const overallSavingsPct = totalRaw > 0 ? (totalCacheRead / totalRaw) * 100 : 0
  const leverage = totalEffective > 0 ? totalRaw / totalEffective : 0

  return (
    <Card className="flex flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Effective vs raw</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              Effective = input + output + cache_create. Gap = cache_read saved.
            </p>
          </div>
          <div className="text-right">
            <p
              className={`font-bold font-mono text-3xl tabular-nums leading-none ${savingsTone(overallSavingsPct)}`}
            >
              {overallSavingsPct.toFixed(0)}
              <span className="text-muted-foreground text-xl">%</span>
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              cache savings
            </p>
          </div>
        </div>
        {totalRaw > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm bg-secondary" aria-hidden />
              <span className="text-muted-foreground">Effective</span>
              <span className="text-foreground">
                {fmtTokens(totalEffective)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="size-2 rounded-sm"
                style={{ background: 'var(--accent)' }}
                aria-hidden
              />
              <span className="text-muted-foreground">Saved</span>
              <span className="text-foreground">
                {fmtTokens(totalCacheRead)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Raw</span>
              <span className="text-foreground">{fmtTokens(totalRaw)}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Leverage</span>
              <span className="text-foreground">×{leverage.toFixed(1)}</span>
            </div>
          </div>
        )}
      </CardHeader>
      {chartData.length === 0 ? (
        <div className="flex h-48 items-center justify-center text-muted-foreground text-sm">
          No data
        </div>
      ) : (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient
                  id="effvsraw-effective"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--secondary)"
                    stopOpacity={0.55}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--secondary)"
                    stopOpacity={0}
                  />
                </linearGradient>
                <linearGradient id="effvsraw-cache" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="var(--accent)"
                    stopOpacity={0.4}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--accent)"
                    stopOpacity={0}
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
              <Area
                type="monotone"
                dataKey="effective"
                stackId="raw"
                stroke="var(--secondary)"
                strokeWidth={1.5}
                fill="url(#effvsraw-effective)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="cache_read"
                stackId="raw"
                stroke="var(--accent)"
                strokeWidth={1.5}
                fill="url(#effvsraw-cache)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}
