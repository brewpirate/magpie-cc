import {
  Bar,
  BarChart,
  CartesianGrid,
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
        <ResponsiveContainer width="100%" height={180}>
          <BarChart
            data={chartData}
            margin={{ top: 5, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid
              stroke="#2a2a3d"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 9, fill: '#5a5a70' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 10, fill: '#5a5a70' }}
              axisLine={false}
              tickLine={false}
              width={30}
            />
            <ReTooltip
              contentStyle={{
                background: '#12121a',
                border: '1px solid #2a2a3d',
                borderRadius: 8,
                fontSize: 11,
              }}
            />
            <Bar dataKey="count" fill="#8b5cf6" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
