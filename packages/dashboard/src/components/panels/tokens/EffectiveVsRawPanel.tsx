import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import type { ChartConfig } from '@/components/ui/Chart'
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

const CHART_CONFIG = {
  total: { label: 'Raw', color: 'var(--accent)' },
  effective: { label: 'Effective', color: 'var(--secondary)' },
} satisfies ChartConfig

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
        <div style={{ height: 200 }}>
          <ChartContainer config={CHART_CONFIG} className="h-full w-full">
            <LineChart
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
                tickFormatter={fmtToks}
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={50}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(v, k) => [
                      fmtToks(typeof v === 'number' ? v : 0),
                      k,
                    ]}
                  />
                }
              />
              <Line
                type="monotone"
                dataKey="total"
                stroke="var(--color-total)"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="effective"
                stroke="var(--color-effective)"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
