import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensTimeline } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtTs(ts: string, bucket: 'hour' | 'day'): string {
  // ts comes from SQLite local-time strftime — already a human-readable string.
  // For hour buckets ('YYYY-MM-DD HH:00') show MM-DD HH:00; for day buckets show MM-DD.
  if (bucket === 'hour') return ts.slice(5, 16)
  return ts.slice(5)
}

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

const COLORS = {
  input: '#4d7cff',
  output: '#8b5cf6',
  cache_read: '#06b6d4',
  cache_create: '#10b981',
}

export function TokensTimeline({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensTimeline(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="timeline" />
  if (!data) return null

  const chartData = data.points.map((p) => ({
    ts: fmtTs(p.ts, data.bucket),
    input: p.input,
    output: p.output,
    cache_read: p.cache_read,
    cache_create: p.cache_create,
    cost_usd: p.cost_usd ?? 0,
  }))

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Burn timeline</CardTitle>
          <span className="font-mono text-text-subtle text-xs">
            {data.bucket === 'hour' ? 'hourly' : 'daily'} · {data.points.length}{' '}
            buckets
          </span>
        </div>
        <CardDescription>
          Input + output + cache_read + cache_create per bucket (raw). The KPI
          strip's "effective" excludes cache_read; here we keep it so spikes in
          cache traffic stay visible.
        </CardDescription>
      </CardHeader>
      {chartData.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-sm text-text-subtle">
          No data in this window
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <AreaChart
            data={chartData}
            margin={{ top: 5, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid
              stroke="#2a2a3d"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="ts"
              tick={{ fontSize: 10, fill: '#5a5a70' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tickFormatter={fmtToks}
              tick={{ fontSize: 10, fill: '#5a5a70' }}
              axisLine={false}
              tickLine={false}
              width={50}
            />
            <ReTooltip
              contentStyle={{
                background: '#12121a',
                border: '1px solid #2a2a3d',
                borderRadius: 8,
                fontSize: 11,
              }}
              formatter={(v, k) => [fmtToks(typeof v === 'number' ? v : 0), k]}
            />
            <Area
              type="monotone"
              dataKey="input"
              stackId="1"
              stroke={COLORS.input}
              fill={COLORS.input}
              fillOpacity={0.6}
            />
            <Area
              type="monotone"
              dataKey="output"
              stackId="1"
              stroke={COLORS.output}
              fill={COLORS.output}
              fillOpacity={0.6}
            />
            <Area
              type="monotone"
              dataKey="cache_read"
              stackId="1"
              stroke={COLORS.cache_read}
              fill={COLORS.cache_read}
              fillOpacity={0.6}
            />
            <Area
              type="monotone"
              dataKey="cache_create"
              stackId="1"
              stroke={COLORS.cache_create}
              fill={COLORS.cache_create}
              fillOpacity={0.6}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
