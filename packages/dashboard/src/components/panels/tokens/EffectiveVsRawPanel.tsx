import {
  CartesianGrid,
  Line,
  LineChart,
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
  return bucket === 'hour' ? ts.slice(5, 16) : ts.slice(5)
}

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

export function EffectiveVsRawPanel({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensTimeline(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="effective vs raw" />
  if (!data) return null

  const chartData = data.points.map((p) => {
    const total = p.input + p.output + p.cache_read + p.cache_create
    const effective = p.input + p.output + p.cache_create
    return { ts: fmtTs(p.ts, data.bucket), total, effective }
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Effective vs raw</CardTitle>
        <CardDescription>
          Effective = input + output + cache_create. Raw includes cache_read
          (billed at ~10%). Gap shows what cache actually bought you.
        </CardDescription>
      </CardHeader>
      {chartData.length === 0 ? (
        <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
          No data
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={200}>
          <LineChart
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
            <Line
              type="monotone"
              dataKey="total"
              stroke="#06b6d4"
              strokeWidth={2}
              dot={false}
              name="raw"
            />
            <Line
              type="monotone"
              dataKey="effective"
              stroke="#8b5cf6"
              strokeWidth={2}
              dot={false}
              name="effective"
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
