import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import type { ChartConfig } from '@/components/ui/Chart'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensTimeline } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtTs(ts: string, bucket: 'hour' | 'day'): string {
  if (bucket === 'hour') return ts.slice(5, 16)
  return ts.slice(5)
}

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

const CHART_CONFIG = {
  input: { label: 'Input', color: 'var(--primary)' },
  output: { label: 'Output', color: 'var(--secondary)' },
  cache_read: { label: 'Cache read', color: 'var(--accent)' },
  cache_create: { label: 'Cache create', color: 'var(--color-status-green)' },
} satisfies ChartConfig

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
          <span className="font-mono text-muted-foreground text-xs">
            {data.bucket === 'hour' ? 'hourly' : 'daily'} · {data.points.length}{' '}
            buckets
          </span>
        </div>
        <CardDescription>
          Input + output + cache_read + cache_create per bucket (raw). The KPI
          strip's "effective" excludes cache_read; here we keep it so spikes in
          cache traffic stay visible.
          {data.using_sessions_fallback && (
            <span className="ml-1 text-status-amber">
              · sessions data (no OTEL events found — enable{' '}
              <span className="font-mono">CLAUDE_OTEL_ENABLED=1</span> for
              per-call granularity)
            </span>
          )}
        </CardDescription>
      </CardHeader>
      {chartData.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
          No data in this window
        </div>
      ) : (
        <div style={{ height: 280 }}>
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
                dataKey="input"
                stroke="var(--color-input)"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="output"
                stroke="var(--color-output)"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="cache_read"
                stroke="var(--color-cache_read)"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="cache_create"
                stroke="var(--color-cache_create)"
                dot={false}
              />
            </LineChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
