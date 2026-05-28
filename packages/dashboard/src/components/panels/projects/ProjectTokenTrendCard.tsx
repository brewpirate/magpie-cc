import type React from 'react'
import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectTokenTrend } from '@/hooks/useQueries'
import { fmtTokens, formatShortDate } from '@/lib/format'
import { effectiveTokensTone } from '@/lib/tone'

/** One day plotted on the token-trend chart: session count plus the average and peak per-session token totals for that day. */
interface TrendDay {
  day: string
  session_count: number
  avg_tokens: number
  max_tokens: number
}

/**
 * Custom Recharts hover tooltip for the token-trend chart: shows the
 * hovered day's date, session count, and average/peak token figures.
 * Returns null when Recharts has no active point.
 */
function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ payload?: TrendDay; dataKey?: string }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-[10px] text-muted-foreground">
        {label ? formatShortDate(label) : ''}
      </p>
      <div className="space-y-0.5 font-mono text-[10px]">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">avg</span>
          <span className="text-foreground">{fmtTokens(row.avg_tokens)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">peak</span>
          <span className="text-foreground">{fmtTokens(row.max_tokens)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">sessions</span>
          <span className="text-foreground">{row.session_count}</span>
        </div>
      </div>
    </ChartTooltip>
  )
}

/**
 * Daily average effective tokens per session — surfaces context-bloat
 * trends. Gradient area for the average, dashed line for the daily peak
 * so outlier sessions stay visible without dominating the y-scale.
 */
export function ProjectTokenTrendCard({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectTokenTrend(hash, range)
  if (isLoading) return <SkeletonCard />

  const daily = (data?.daily ?? []) as TrendDay[]
  const overall = data?.overall

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Token Trend</CardTitle>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {overall
                ? `peak ${fmtTokens(overall.max_tokens)} · per-session`
                : '—'}
            </p>
          </div>
          {overall && (
            <div className="text-right">
              <p
                className={cn(
                  'font-bold font-mono text-3xl tabular-nums leading-none',
                  effectiveTokensTone(overall.avg_tokens),
                )}
              >
                {fmtTokens(overall.avg_tokens)}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                avg / session
              </p>
            </div>
          )}
        </div>
      </CardHeader>

      {daily.length === 0 ? (
        <EmptyState message="No session token data in this range" />
      ) : (
        <div className="min-h-[100px] flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={daily}
              margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient
                  id="project-trend-fill"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--primary)"
                    stopOpacity={0.45}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--primary)"
                    stopOpacity={0}
                  />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="day"
                tickFormatter={formatShortDate}
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={fmtTokens}
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                width={40}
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
                dataKey="avg_tokens"
                fill="url(#project-trend-fill)"
                stroke="var(--primary)"
                strokeWidth={1.75}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="max_tokens"
                stroke="var(--color-status-orange)"
                strokeWidth={1}
                strokeDasharray="3 3"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}
