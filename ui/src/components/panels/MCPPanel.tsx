import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useMcp, useMcpTools } from '@/hooks/useQueries'
import type { McpServer } from '@/lib/api'

type Range = 'today' | '7d' | '30d'

function fmtMs(n: number | null) {
  if (n == null) return '—'
  return n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${n}ms`
}

function ToolRow({
  tool,
}: {
  tool: {
    tool: string
    callCount: number
    p50Ms: number | null
    p95Ms: number | null
    maxMs: number | null
    errorRate: number
  }
}) {
  return (
    <tr className="border-border/40 border-b hover:bg-surface-2/50">
      <td className="py-1.5 pr-4 pl-4 font-mono text-text-dim text-xs">
        {tool.tool}
      </td>
      <td className="text-right font-mono text-text text-xs">
        {fmtMs(tool.p50Ms)}
      </td>
      <td
        className={`text-right font-mono text-xs ${(tool.p95Ms ?? 0) >= 10000 ? 'text-status-red' : (tool.p95Ms ?? 0) < 500 ? 'text-status-green' : 'text-text'}`}
      >
        {fmtMs(tool.p95Ms)}
      </td>
      <td className="text-right font-mono text-text-subtle text-xs">
        {tool.callCount}
      </td>
      <td className="pr-2 text-right font-mono text-xs">
        {tool.errorRate > 0.1 ? (
          <span className="text-status-red">
            {Math.round(tool.errorRate * 100)}%
          </span>
        ) : (
          <span className="text-text-subtle">
            {Math.round(tool.errorRate * 100)}%
          </span>
        )}
      </td>
    </tr>
  )
}

function ServerRow({
  server,
  range,
  defaultOpen,
}: {
  server: McpServer
  range: Range
  defaultOpen: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const { data, isLoading } = useMcpTools(server.server, range, open)

  return (
    <div className="border-border/40 border-b last:border-0">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2/60"
      >
        <ChevronRight
          size={14}
          className={`shrink-0 text-text-subtle transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
        />
        <span className="flex-1 truncate font-mono text-sm text-text">
          {server.server}
        </span>
        <span className="mr-2 font-mono text-text-subtle text-xs">
          {server.totalCalls} calls
        </span>
        {server.p95LatencyMs != null && (
          <span
            className={`mr-2 font-mono text-xs ${server.p95LatencyMs >= 10000 ? 'text-status-red' : 'text-text-dim'}`}
          >
            p95 {fmtMs(server.p95LatencyMs)}
          </span>
        )}
        {server.errorCount > 0 && (
          <Badge color="red">{server.errorCount} err</Badge>
        )}
      </button>

      {open && (
        <div className="pb-2">
          {isLoading ? (
            <div className="mx-3 h-12 animate-pulse rounded bg-surface-2" />
          ) : !data?.tools.length ? (
            <p className="px-8 py-2 text-text-subtle text-xs">
              No tool data for range
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-text-subtle">
                  <th className="py-1 pl-4 text-left font-mono font-normal">
                    Tool
                  </th>
                  <th className="text-right font-mono font-normal">p50</th>
                  <th className="text-right font-mono font-normal">p95</th>
                  <th className="text-right font-mono font-normal">N</th>
                  <th className="pr-2 text-right font-mono font-normal">
                    err%
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.tools.map((t) => (
                  <ToolRow key={t.tool} tool={t} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}

export function MCPPanel() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useMcp(range)

  if (isLoading) return <SkeletonCard />
  const servers = data?.servers ?? []

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>MCP Servers</CardTitle>
          <div className="flex gap-1">
            {(['today', '7d', '30d'] as Range[]).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`rounded px-2 py-1 font-mono text-xs transition-colors ${range === r ? 'bg-accent/20 text-accent' : 'text-text-subtle hover:text-text-dim'}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      {servers.length === 0 ? (
        <EmptyState
          message="No MCP server data"
          detail="Use Claude Code with MCP servers to populate."
        />
      ) : (
        <div className="mt-2 overflow-hidden rounded-lg border border-border">
          {servers.map((s, i) => (
            <ServerRow
              key={s.server}
              server={s}
              range={range}
              defaultOpen={i === 0}
            />
          ))}
        </div>
      )}
    </Card>
  )
}
