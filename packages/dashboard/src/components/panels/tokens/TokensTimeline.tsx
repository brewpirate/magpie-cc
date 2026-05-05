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
  // ts comes from SQLite local-time strftime — already a human-readable string.
  // For hour buckets ('YYYY-MM-DD HH:00') show MM-DD HH:00; for day buckets show MM-DD.
  if (bucket === 'hour') return ts.slice(5, 16)
  return ts.slice(5)
}

/**
 * Converts a UTC ISO string to the same local-time bucket key format that
 * SQLite strftime produces ('YYYY-MM-DD HH:00' for hour, 'YYYY-MM-DD' for day).
 * Used to synthesise boundary points that anchor the x-axis to the full window.
 */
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

  const zeroPoint = {
    input: 0,
    output: 0,
    cache_read: 0,
    cache_create: 0,
    cost_usd: 0,
  }
  const chartData = data.points.map((p) => ({
    ts: fmtTs(p.ts, data.bucket),
    input: p.input,
    output: p.output,
    cache_read: p.cache_read,
    cache_create: p.cache_create,
    cost_usd: p.cost_usd ?? 0,
  }))

  // Pad with synthetic zero-value points at the window boundaries so the x-axis
  // spans the full requested range even when data starts or ends mid-window.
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
              dataKey="input"
              stroke={COLORS.input}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="output"
              stroke={COLORS.output}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="cache_read"
              stroke={COLORS.cache_read}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="cache_create"
              stroke={COLORS.cache_create}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
