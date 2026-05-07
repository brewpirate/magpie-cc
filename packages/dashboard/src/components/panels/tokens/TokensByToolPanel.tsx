import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { ChartContainer } from '@/components/ui/Chart'
import type { ChartConfig } from '@/components/ui/Chart'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensByTool } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtTokens } from '@/lib/format'

const CHART_TOP_TOOLS_COUNT = 15
const TABLE_TOP_TOOLS_COUNT = 10
const CHART_HEIGHT_PX = 240

const CHART_CONFIG = {
  total_input_tokens: {
    label: 'Total input tokens',
    color: 'var(--secondary)',
  },
} satisfies ChartConfig

/**
 * Horizontal bar chart ranking tools by total input tokens injected.
 * Requires OTEL_LOG_TOOL_DETAILS=1 to populate data. Shows p50/p95 per-call
 * token counts to surface tools that occasionally inject outsized context.
 */
export function TokensByToolPanel({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensByTool(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="by tool" />
  if (!data || data.tools.length === 0) return null

  const chartData = data.tools.slice(0, CHART_TOP_TOOLS_COUNT).map((tool) => ({
    name: tool.tool_name,
    total_input_tokens: tool.total_input_tokens,
  }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Top tools by input tokens</CardTitle>
        <CardDescription>
          Which tools inflate prompts most. Requires{' '}
          <span className="font-mono">OTEL_LOG_TOOL_DETAILS=1</span>. p95
          surfaces tools that occasionally inject outsized context.
        </CardDescription>
      </CardHeader>

      <div style={{ height: CHART_HEIGHT_PX }}>
        <ChartContainer config={CHART_CONFIG} className="h-full w-full">
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 4, right: 16, bottom: 4, left: 80 }}
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              tickFormatter={fmtTokens}
              tick={{ fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              tick={{ fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={78}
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
              formatter={(value) => [
                typeof value === 'number' ? fmtTokens(value) : String(value),
                'Input tokens',
              ]}
            />
            <Bar
              dataKey="total_input_tokens"
              fill="var(--color-total_input_tokens)"
            />
          </BarChart>
        </ChartContainer>
      </div>

      <div className="mt-2 space-y-1 px-6 pb-4 text-xs">
        {data.tools.slice(0, TABLE_TOP_TOOLS_COUNT).map((tool) => (
          <div
            key={tool.tool_name}
            className="flex items-center justify-between"
          >
            <span className="font-mono text-foreground">{tool.tool_name}</span>
            <span className="text-muted-foreground">
              {tool.call_count}× calls ·{' '}
              {tool.p50_input_tokens != null
                ? fmtTokens(tool.p50_input_tokens)
                : '—'}{' '}
              p50 ·{' '}
              {tool.p95_input_tokens != null
                ? fmtTokens(tool.p95_input_tokens)
                : '—'}{' '}
              p95
            </span>
          </div>
        ))}
      </div>
    </Card>
  )
}
