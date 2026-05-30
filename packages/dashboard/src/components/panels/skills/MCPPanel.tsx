import { ChevronRight } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useMcp, useMcpTools } from '@/hooks/useQueries'
import type { McpServer } from '@/lib/api'
import { fmtMs } from '@/lib/format'
import type { RangePreset } from '@/lib/schemas'

/**
 * The MCP panel's time-window union. Narrows the shared {@link RangePreset} to
 * exclude `24h` and `all` because the MCP tool-stats endpoint only buckets the
 * presets kept here; offering the others would query ranges it can't serve.
 */
type Range = Exclude<RangePreset, '24h' | 'all'>

/**
 * Renders one tool's latency row inside a server's expanded table. Colours the
 * p95 cell (red when very slow, green when fast) and the error-rate cell so a
 * reviewer can spot a misbehaving tool without reading every number.
 */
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
}): React.ReactElement {
  const p95Val = tool.p95Ms ?? 0
  let p95Color = 'text-foreground'
  if (p95Val >= 10_000) p95Color = 'text-status-red'
  else if (p95Val < 500) p95Color = 'text-status-green'
  return (
    <TableRow>
      <TableCell className="pl-4 font-mono text-muted-foreground">
        {tool.tool}
      </TableCell>
      <TableCell className="text-right font-mono text-foreground">
        {fmtMs(tool.p50Ms)}
      </TableCell>
      <TableCell className={`text-right font-mono ${p95Color}`}>
        {fmtMs(tool.p95Ms)}
      </TableCell>
      <TableCell className="text-right font-mono text-muted-foreground">
        {tool.callCount}
      </TableCell>
      <TableCell className="pr-2 text-right font-mono">
        {tool.errorRate > 0.1 ? (
          <span className="text-status-red">
            {Math.round(tool.errorRate * 100)}%
          </span>
        ) : (
          <span className="text-muted-foreground">
            {Math.round(tool.errorRate * 100)}%
          </span>
        )}
      </TableCell>
    </TableRow>
  )
}

/**
 * One expandable MCP server row: header with the server name/status, and on
 * expand the per-tool latency table. Lazily fetches tool stats only while open
 * (`enabled: open`) so collapsed servers don't poll the API for data the user
 * isn't looking at.
 */
function ServerRow({
  server,
  range,
  defaultOpen,
}: {
  server: McpServer
  range: Range
  defaultOpen: boolean
}): React.ReactElement {
  const [open, setOpen] = useState(defaultOpen)
  const { data, isLoading } = useMcpTools({
    server: server.server,
    range,
    enabled: open,
  })

  const toolTable = !data?.tools.length ? (
    <p className="px-8 py-2 text-muted-foreground text-xs">
      No tool data for range
    </p>
  ) : (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-4">Tool</TableHead>
          <TableHead className="text-right">p50</TableHead>
          <TableHead className="text-right">p95</TableHead>
          <TableHead className="text-right">N</TableHead>
          <TableHead className="pr-2 text-right">err%</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.tools.map((tool) => (
          <ToolRow key={tool.tool} tool={tool} />
        ))}
      </TableBody>
    </Table>
  )
  const toolContent = isLoading ? (
    <div className="mx-3 h-12 animate-pulse rounded bg-muted" />
  ) : (
    toolTable
  )

  return (
    <div className="border-border/40 border-b last:border-0">
      <button
        type="button"
        onClick={() => setOpen((open) => !open)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60"
      >
        <ChevronRight
          size={14}
          className={`shrink-0 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
        />
        <span className="flex-1 truncate font-mono text-foreground text-sm">
          {server.server}
        </span>
        <span className="mr-2 font-mono text-muted-foreground text-xs">
          {server.totalCalls} calls
        </span>
        {server.p95LatencyMs != null && (
          <span
            className={`mr-2 font-mono text-xs ${server.p95LatencyMs >= 10_000 ? 'text-status-red' : 'text-muted-foreground'}`}
          >
            p95 {fmtMs(server.p95LatencyMs)}
          </span>
        )}
        {server.errorCount > 0 && (
          <Badge color="red">{server.errorCount} err</Badge>
        )}
      </button>

      {open && <div className="pb-2">{toolContent}</div>}
    </div>
  )
}

/**
 * Skills-page panel listing MCP server stats and per-tool latency.
 * Owns its own range state since the skills page doesn't share the
 * Tokens page's range bar. Lifecycle stays inline because the loaded
 * body owns local `range` state (which drives the query) the
 * MagpieQueryCard wrapper can't see; chrome (title + range presets in
 * the actions slot) sits in {@link MagpieCard}.
 */
export function MCPPanel(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading, isError, error } = useMcp(range)
  const servers = data?.servers ?? []

  // Range-preset toggle moved to the chrome's actions slot — drives
  // the query directly so swapping ranges is a one-click control
  // visible without scrolling into the body.
  const rangeActions = (
    <div className="flex gap-1">
      {(['today', '7d', '30d'] as Range[]).map((preset) => (
        <button
          type="button"
          key={preset}
          onClick={(): void => setRange(preset)}
          className={`rounded px-2 py-1 font-mono text-xs transition-colors ${range === preset ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-muted-foreground'}`}
        >
          {preset}
        </button>
      ))}
    </div>
  )

  return (
    <MagpieCard
      id={id}
      title="MCP Servers"
      actions={rangeActions}
      defaultColSpan={12}
      {...gridProps}
    >
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState error={error} label="MCP servers" />}
      {!(isLoading || isError) && servers.length === 0 && (
        <EmptyState
          message="No MCP server data"
          detail="Use Claude Code with MCP servers to populate."
        />
      )}
      {!(isLoading || isError) && servers.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-border">
          {servers.map((server, serverIndex) => (
            <ServerRow
              key={server.server}
              server={server}
              range={range}
              defaultOpen={serverIndex === 0}
            />
          ))}
        </div>
      )}
    </MagpieCard>
  )
}
