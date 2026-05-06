import { Area, ComposedChart, Line, XAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import type { ChartConfig } from '@/components/ui/Chart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectTokenTrend } from '@/hooks/useQueries'

function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`
  return String(value)
}

const CHART_CONFIG = {
  avg_tokens: { label: 'Avg tokens', color: 'var(--primary)' },
  max_tokens: { label: 'Max tokens', color: 'var(--color-status-orange)' },
} satisfies ChartConfig

/**
 * Line chart of daily average effective tokens per session. Surfaces context
 * bloat trends — a rising average signals sessions are consuming more context
 * over time, which drives cost and latency. Max line shows outlier sessions.
 */
export function ProjectTokenTrendCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectTokenTrend(hash, range)

  if (isLoading) return <SkeletonCard />

  const daily = data?.daily ?? []
  const overall = data?.overall

  if (daily.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Token Trend</CardTitle>
        </CardHeader>
        <p className="py-6 text-center text-muted-foreground text-xs">
          No sessions with token data in this range
        </p>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Token Trend</CardTitle>
        {overall && (
          <span className="text-muted-foreground text-xs">
            avg {formatTokens(overall.avg_tokens)} · peak{' '}
            {formatTokens(overall.max_tokens)}
          </span>
        )}
      </CardHeader>
      <div style={{ height: 100 }}>
        <ChartContainer config={CHART_CONFIG} className="h-full w-full">
          <ComposedChart data={daily}>
            <XAxis
              dataKey="day"
              tick={{ fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(value) => [
                    typeof value === 'number'
                      ? formatTokens(value)
                      : String(value),
                  ]}
                />
              }
            />
            <Area
              type="monotone"
              dataKey="avg_tokens"
              fill="var(--color-avg_tokens)"
              fillOpacity={0.2}
              stroke="var(--color-avg_tokens)"
              strokeWidth={2}
              dot={false}
              name="avg tokens"
            />
            <Line
              type="monotone"
              dataKey="max_tokens"
              stroke="var(--color-max_tokens)"
              strokeWidth={1}
              dot={false}
              strokeDasharray="3 3"
              name="max tokens"
            />
          </ComposedChart>
        </ChartContainer>
      </div>
    </Card>
  )
}
