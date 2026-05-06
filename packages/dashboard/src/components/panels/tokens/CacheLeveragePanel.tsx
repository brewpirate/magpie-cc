import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import type { ChartConfig } from '@/components/ui/Chart'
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

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

const CHART_CONFIG = {
  billable: { label: 'Billable', color: 'var(--accent)' },
  rate: { label: 'Hit rate', color: 'var(--color-status-green)' },
} satisfies ChartConfig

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
        <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
          No data
        </div>
      ) : (
        <div style={{ height: 200 }}>
          <ChartContainer config={CHART_CONFIG} className="h-full w-full">
            <ComposedChart
              data={chartData}
              margin={{ top: 5, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="ts"
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                yAxisId="rate"
                tickFormatter={(v) => `${v.toFixed(0)}%`}
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={40}
                domain={[0, 100]}
              />
              <YAxis
                yAxisId="bill"
                orientation="right"
                tickFormatter={fmtToks}
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={50}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(v, k) => {
                      const n = typeof v === 'number' ? v : 0
                      return k === 'rate'
                        ? [`${n.toFixed(1)}%`, 'hit rate']
                        : [fmtToks(n), 'billable']
                    }}
                  />
                }
              />
              <Bar
                yAxisId="bill"
                dataKey="billable"
                fill="var(--color-billable)"
                fillOpacity={0.4}
              />
              <Line
                yAxisId="rate"
                dataKey="rate"
                stroke="var(--color-rate)"
                strokeWidth={2}
                dot={false}
              />
            </ComposedChart>
          </ChartContainer>
        </div>
      )}
      {data.create_spikes.length > 0 && (
        <div className="mt-3 text-muted-foreground text-xs">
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
