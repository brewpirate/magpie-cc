import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectTokenTrend } from '@/hooks/useQueries'

function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`
  return String(value)
}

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
      <ResponsiveContainer width="100%" height={100}>
        <ComposedChart data={daily}>
          <XAxis
            dataKey="day"
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
          />
          <ReTooltip
            contentStyle={{
              background: '#12121a',
              border: '1px solid #2a2a3d',
              borderRadius: 8,
              fontSize: 11,
            }}
            formatter={(value) => [
              typeof value === 'number' ? formatTokens(value) : String(value),
            ]}
          />
          <Area
            type="monotone"
            dataKey="avg_tokens"
            fill="#6366f1"
            fillOpacity={0.2}
            stroke="#6366f1"
            strokeWidth={2}
            dot={false}
            name="avg tokens"
          />
          <Line
            type="monotone"
            dataKey="max_tokens"
            stroke="#f97316"
            strokeWidth={1}
            dot={false}
            strokeDasharray="3 3"
            name="max tokens"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </Card>
  )
}
