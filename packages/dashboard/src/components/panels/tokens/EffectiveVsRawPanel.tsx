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
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { useTokensTimeline } from '@/hooks/useQueries'
import type { TokensQuery, TokensTimelineResponse } from '@/lib/api'
import { fmtTokens } from '@/lib/format'
import { ratioTone } from '@/lib/tone'

/** Trims an ISO timestamp into a compact axis label. */
function fmtTs(timestamp: string, bucket: 'hour' | 'day'): string {
  return bucket === 'hour' ? timestamp.slice(5, 16) : timestamp.slice(5)
}

/**
 * One plotted point in the effective-vs-raw timeline — the per-bucket
 * token figures and pre-computed savings percentage the chart and
 * {@link CustomTooltip} render.
 */
interface ChartPoint {
  ts: string
  effective: number
  cache_read: number
  total: number
  savings_pct: number
}

/** Hover card for the effective-vs-raw area chart. */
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

/** `pct` is 0–100 scale; {@link ratioTone} expects 0–1. */
function savingsTone(pct: number): string {
  return ratioTone(pct / 100)
}

/**
 * Folds the timeline data into ChartPoint[] + aggregate totals.
 * Extracted so the body can reuse the computation without inlining
 * the reduce chain.
 */
function foldTimeline(data: TokensTimelineResponse): {
  chartData: ChartPoint[]
  totalEffective: number
  totalCacheRead: number
  totalRaw: number
  overallSavingsPct: number
  leverage: number
} {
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
  return {
    chartData,
    totalEffective,
    totalCacheRead,
    totalRaw,
    overallSavingsPct,
    leverage,
  }
}

/**
 * Headline cache-savings-% block rendered in {@link MagpieCard}'s
 * actions slot.
 */
function SavingsActions({
  overallSavingsPct,
}: {
  overallSavingsPct: number
}): React.ReactElement {
  return (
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
  )
}

/** Body of the loaded card: legend strip + stacked-area chart. */
function EffectiveVsRawBody({
  data,
}: {
  data: TokensTimelineResponse
}): React.ReactElement {
  const { chartData, totalEffective, totalCacheRead, totalRaw, leverage } =
    foldTimeline(data)

  if (chartData.length === 0) {
    return <EmptyState message="No timeline data in this window" />
  }

  return (
    <>
      {totalRaw > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-secondary" aria-hidden />
            <span className="text-muted-foreground">Effective</span>
            <span className="text-foreground">{fmtTokens(totalEffective)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-sm"
              style={{ background: 'var(--accent)' }}
              aria-hidden
            />
            <span className="text-muted-foreground">Saved</span>
            <span className="text-foreground">{fmtTokens(totalCacheRead)}</span>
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
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.4} />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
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
    </>
  )
}

/**
 * Tokens-page panel comparing "raw tokens charged" vs "effective
 * tokens" (raw minus cache reads). Quantifies the prompt-cache
 * savings as concrete tokens, not just a ratio. Composes the Magpie
 * card system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function EffectiveVsRawPanel(
  props: { id: string; query: TokensQuery } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, query: tokensQuery, ...gridProps } = props
  const query = useTokensTimeline(tokensQuery)
  const { data } = query

  // Pre-compute the headline savings percentage from the data when
  // available, so the chrome shows a real number while the body's
  // chart renders below. Plain let/if rather than an IIFE-in-ternary
  // so the branch reads without reasoning (the-posture rule 4).
  let actions: React.ReactElement | null = null
  if (data !== undefined) {
    const { overallSavingsPct } = foldTimeline(data)
    actions = <SavingsActions overallSavingsPct={overallSavingsPct} />
  }

  return (
    <MagpieCard
      id={id}
      title="Effective vs raw"
      subtitle="Effective = input + output + cache_create. Gap = cache_read saved."
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="effective vs raw" />
        )}
      >
        {(loaded: TokensTimelineResponse): React.ReactElement => (
          <EffectiveVsRawBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
