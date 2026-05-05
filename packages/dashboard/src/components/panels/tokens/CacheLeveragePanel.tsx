import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Badge } from '@/components/ui/Badge'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensCacheLeverage } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtTs(ts: string, bucket: 'hour' | 'day'): string {
  return bucket === 'hour' ? ts.slice(5, 16) : ts.slice(5)
}

function isoToRawBucketKey(iso: string, bucket: 'hour' | 'day'): string {
  const date = new Date(iso)
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  if (bucket === 'day') return `${yyyy}-${mm}-${dd}`
  const hh = String(date.getHours()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd} ${hh}:00`
}

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

export function CacheLeveragePanel({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensCacheLeverage(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="cache leverage" />
  if (!data) return null

  // Skip points with null hit_rate (no input/read traffic in that bucket).
  // Recharts handles a null `rate` by breaking the line, but the bar would
  // render as 0 — better to drop the point entirely.
  const chartData = data.points
    .filter((p) => p.hit_rate != null)
    .map((p) => ({
      ts: fmtTs(p.ts, data.bucket),
      rate: (p.hit_rate as number) * 100,
      billable: p.billable,
    }))

  // Pad with boundary points so the x-axis spans the full requested window.
  const zeroPoint = { rate: 0, billable: 0 }
  if (data.from !== null) {
    const fromRaw = isoToRawBucketKey(data.from, data.bucket)
    const firstRaw = data.points[0]?.ts ?? ''
    if (firstRaw > fromRaw) {
      chartData.unshift({ ts: fmtTs(fromRaw, data.bucket), ...zeroPoint })
    }
  }
  if (data.to !== null) {
    const toRaw = isoToRawBucketKey(data.to, data.bucket)
    const lastRaw = data.points[data.points.length - 1]?.ts ?? ''
    if (!lastRaw || lastRaw < toRaw) {
      chartData.push({ ts: fmtTs(toRaw, data.bucket), ...zeroPoint })
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Cache leverage</CardTitle>
          {data.create_spikes.length > 0 && (
            <Badge color="amber">{data.create_spikes.length} spike(s)</Badge>
          )}
        </div>
        <CardDescription>
          Hit rate = cache_read / (cache_read + input). Spikes = cache_create
          &gt; 3× window median.
        </CardDescription>
      </CardHeader>
      {chartData.length === 0 ? (
        <div className="flex h-48 items-center justify-center text-sm text-text-subtle">
          No data
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={200}>
          <ComposedChart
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
              yAxisId="rate"
              tickFormatter={(v) => `${v.toFixed(0)}%`}
              tick={{ fontSize: 10, fill: '#5a5a70' }}
              axisLine={false}
              tickLine={false}
              width={40}
              domain={[0, 100]}
            />
            <YAxis
              yAxisId="bill"
              orientation="right"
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
              formatter={(v, k) => {
                const n = typeof v === 'number' ? v : 0
                return k === 'rate'
                  ? [`${n.toFixed(1)}%`, 'hit rate']
                  : [fmtToks(n), 'billable']
              }}
            />
            <Bar
              yAxisId="bill"
              dataKey="billable"
              fill="#06b6d4"
              fillOpacity={0.4}
            />
            <Line
              yAxisId="rate"
              dataKey="rate"
              stroke="#10b981"
              strokeWidth={2}
              dot={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      )}
      {data.create_spikes.length > 0 && (
        <div className="mt-3 text-text-subtle text-xs">
          Spike timestamps:{' '}
          <span className="font-mono text-status-amber">
            {data.create_spikes
              .map((s) => fmtTs(s.ts, data.bucket))
              .slice(0, 5)
              .join(', ')}
            {data.create_spikes.length > 5 &&
              ` +${data.create_spikes.length - 5} more`}
          </span>
        </div>
      )}
    </Card>
  )
}
