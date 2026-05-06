import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartContainer } from '@/components/ui/Chart'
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
import { useTokensPromptDistribution } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

function fmtBin(lo: number, hi: number): string {
  if (hi < 0) return `${fmtToks(lo)}+`
  return `${fmtToks(lo)}–${fmtToks(hi)}`
}

const CHART_CONFIG = {
  count: { label: 'Sessions', color: 'var(--secondary)' },
} satisfies ChartConfig

export function PromptDistributionChart({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensPromptDistribution(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="prompt distribution" />
  if (!data) return null

  const chartData = data.histogram.map((b) => ({
    label: fmtBin(b.bucket_lo, b.bucket_hi),
    count: b.count,
  }))

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Prompt size distribution</CardTitle>
          <div className="flex items-center gap-2">
            {data.low_sample && (
              <Badge color="amber">low sample (N={data.n})</Badge>
            )}
            {!data.low_sample && (
              <span className="font-mono text-muted-foreground text-xs">
                N={data.n}
              </span>
            )}
          </div>
        </div>
        <CardDescription>
          Per-prompt input_tokens. Requires{' '}
          <span className="font-mono">OTEL_LOG_TOOL_DETAILS=1</span>. p95
          surfaces silent killers (e.g. an MCP tool stuffing 80k into every
          prompt).
        </CardDescription>
      </CardHeader>

      <div className="mb-3 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded bg-muted p-2">
          <span className="kicker">p50</span>
          <p className="mt-0.5 font-mono text-foreground">
            {data.p50 != null ? fmtToks(data.p50) : '—'}
          </p>
        </div>
        <div className="rounded bg-muted p-2">
          <span className="kicker">p95</span>
          <p className="mt-0.5 font-mono text-foreground">
            {data.p95 != null ? fmtToks(data.p95) : '—'}
          </p>
        </div>
        <div className="rounded bg-muted p-2">
          <span className="kicker">max</span>
          <p className="mt-0.5 font-mono text-foreground">
            {data.max != null ? fmtToks(data.max) : '—'}
          </p>
        </div>
      </div>

      {data.n === 0 ? (
        <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
          No prompt-level data
        </div>
      ) : (
        <div style={{ height: 180 }}>
          <ChartContainer config={CHART_CONFIG} className="h-full w-full">
            <BarChart
              data={chartData}
              margin={{ top: 5, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 9 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={30}
              />
              <Tooltip
                contentStyle={{
                  background: 'var(--card)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  fontSize: 12,
                }}
                labelStyle={{ color: 'var(--foreground)', fontWeight: 500 }}
                itemStyle={{ color: 'var(--foreground)' }}
                formatter={(v) => [v, 'Sessions']}
              />
              <Bar dataKey="count" fill="var(--color-count)" />
            </BarChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
