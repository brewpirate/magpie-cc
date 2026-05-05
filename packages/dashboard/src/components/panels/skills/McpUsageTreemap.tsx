import { ResponsiveContainer, Tooltip, Treemap } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useMcpUsage } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const SERVER_COLORS = [
  '#4d7cff',
  '#10b981',
  '#f97316',
  '#a855f7',
  '#06b6d4',
  '#f59e0b',
  '#e11d48',
]

interface TreemapLeaf {
  name: string
  size: number
  errors: number
  fill: string
}

interface TreemapServer {
  name: string
  fill: string
  children: TreemapLeaf[]
}

function TooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: TreemapLeaf }>
}) {
  if (!(active && payload?.length)) return null
  const item = payload[0]?.payload
  if (!(item && 'errors' in item)) return null
  return (
    <div className="rounded border border-border bg-surface p-2 font-mono text-xs">
      <p className="text-text">{item.name}</p>
      <p className="text-text-subtle">{item.size.toLocaleString()} calls</p>
      {item.errors > 0 && (
        <p className="text-status-red">{item.errors} errors</p>
      )}
    </div>
  )
}

/**
 * Two-level treemap of MCP server → tool call counts. Sized by call count;
 * tools with errors are tinted red. Replaces the flat MCP list with a layout
 * that immediately reveals which servers and tools dominate usage.
 */
export function McpUsageTreemap({ range = '7d' }: { range?: Range }) {
  const { data, isLoading } = useMcpUsage(range)

  if (isLoading) return <SkeletonCard />

  const rows = data?.rows ?? []
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>MCP Usage</CardTitle>
        </CardHeader>
        <EmptyState
          message="No MCP usage"
          detail="No MCP tool calls recorded."
        />
      </Card>
    )
  }

  const servers = new Map<string, TreemapLeaf[]>()
  for (const row of rows) {
    const children = servers.get(row.server) ?? []
    children.push({
      name: row.tool,
      size: row.calls,
      errors: row.errors,
      fill: '',
    })
    servers.set(row.server, children)
  }

  const treeData: TreemapServer[] = Array.from(servers.entries()).map(
    ([serverName, children], index) => {
      const baseColor = SERVER_COLORS[index % SERVER_COLORS.length] ?? '#4d7cff'
      return {
        name: serverName,
        fill: baseColor,
        children: children.map((child) => ({
          ...child,
          fill: child.errors > 0 ? '#ef4444' : baseColor,
        })),
      }
    },
  )

  const totalCalls = rows.reduce((sum, r) => sum + r.calls, 0)
  const totalErrors = rows.reduce((sum, r) => sum + r.errors, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>MCP Usage</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {totalCalls.toLocaleString()} calls
          {totalErrors > 0 && (
            <span className="ml-2 text-status-red">
              {totalErrors} error{totalErrors > 1 ? 's' : ''}
            </span>
          )}
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={240}>
        <Treemap
          data={treeData as unknown as Array<Record<string, unknown>>}
          dataKey="size"
          nameKey="name"
          aspectRatio={4 / 3}
        >
          <Tooltip content={<TooltipContent />} />
        </Treemap>
      </ResponsiveContainer>
    </Card>
  )
}
