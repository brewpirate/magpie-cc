import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useToolSizeLatency } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const SCATTER_COLORS = [
  '#4d7cff',
  '#10b981',
  '#f97316',
  '#f59e0b',
  '#a855f7',
  '#06b6d4',
  '#e11d48',
]
const TOP_TOOLS_LIMIT = 7

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

function fmtMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

interface ScatterPoint {
  size_bytes: number
  duration_ms: number
  success: boolean
}

function TooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: ScatterPoint; name: string }>
}) {
  if (!(active && payload?.length)) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <div className="rounded border border-border bg-surface p-2 font-mono text-xs">
      <p className="text-text">{fmtBytes(point.size_bytes)}</p>
      <p className="text-text-subtle">{fmtMs(point.duration_ms)}</p>
      {!point.success && <p className="text-status-red">failed</p>}
    </div>
  )
}

/**
 * Scatter plot of tool result payload size (x) vs execution duration (y).
 * Tools in the upper-right corner are both slow and data-heavy — prime
 * candidates for caching or chunked output. Red dots indicate failures.
 */
export function ToolSizeLatencyCard({ range }: { range: Range }) {
  const { data, isLoading } = useToolSizeLatency(range)

  if (isLoading) return <SkeletonCard />

  const allPoints = data?.points ?? []
  if (allPoints.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Tool Size vs Latency</CardTitle>
        </CardHeader>
        <EmptyState
          message="No data"
          detail="Requires tool_result_size_bytes in OTEL events."
        />
      </Card>
    )
  }

  const countByTool = new Map<string, number>()
  for (const point of allPoints) {
    countByTool.set(
      point.tool_name,
      (countByTool.get(point.tool_name) ?? 0) + 1,
    )
  }
  const topTools = Array.from(countByTool.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, TOP_TOOLS_LIMIT)
    .map(([name]) => name)

  const byTool = new Map<string, ScatterPoint[]>()
  for (const point of allPoints) {
    if (!topTools.includes(point.tool_name)) continue
    const arr = byTool.get(point.tool_name) ?? []
    arr.push(point)
    byTool.set(point.tool_name, arr)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tool Size vs Latency</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {allPoints.length.toLocaleString()} data points
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={200}>
        <ScatterChart>
          <CartesianGrid stroke="#2a2a3d" strokeDasharray="3 3" />
          <XAxis
            dataKey="size_bytes"
            type="number"
            scale="log"
            domain={['auto', 'auto']}
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={fmtBytes}
            name="Size"
          />
          <YAxis
            dataKey="duration_ms"
            type="number"
            scale="log"
            domain={['auto', 'auto']}
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={fmtMs}
            width={36}
            name="Duration"
          />
          <ReTooltip content={<TooltipContent />} />
          {topTools.map((toolName, index) => (
            <Scatter
              key={toolName}
              name={toolName}
              data={byTool.get(toolName) ?? []}
              fill={SCATTER_COLORS[index % SCATTER_COLORS.length]}
              opacity={0.7}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
      <div className="mt-1 flex flex-wrap gap-3 px-2 pb-2">
        {topTools.map((toolName, index) => (
          <div key={toolName} className="flex items-center gap-1 text-xs">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                background: SCATTER_COLORS[index % SCATTER_COLORS.length],
              }}
            />
            <span className="font-mono text-text-subtle">{toolName}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}
