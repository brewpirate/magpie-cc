import type React from 'react'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useCompactionCliff } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtTokens, shortId } from '@/lib/format'

/** Local cost formatter that keeps sub-cent figures legible (3 decimals down to a "<$0.001" floor) so the per-session compaction costs in this table don't all collapse to "$0.00". */
function fmtCost(value: number | null | undefined): string {
  if (value == null) return '—'
  if (value === 0) return '$0.00'
  if (value >= 1) return `$${value.toFixed(2)}`
  if (value >= 0.001) return `$${value.toFixed(3)}`
  return '<$0.001'
}

/**
 * Lists sessions that compacted 2+ times, signalling runaway context growth.
 * Hidden when the active window is a custom date range (the endpoint only
 * accepts named ranges) or when no qualifying sessions exist.
 */
export function CompactionCliffPanel({
  query,
}: {
  query: TokensQuery
}): React.ReactElement | null {
  const range = 'range' in query ? query.range : '7d'
  const { data, isLoading, isError, error } = useCompactionCliff(range)
  if (!('range' in query)) return null

  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="compaction cliff" />
  if (!data || data.sessions.length === 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Compaction cliff</CardTitle>
        <CardDescription>
          Sessions that hit context limits and compacted 2+ times — signal of
          runaway context growth.
        </CardDescription>
      </CardHeader>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Session</TableHead>
            <TableHead className="text-right">Compactions</TableHead>
            <TableHead className="text-right">Tokens</TableHead>
            <TableHead className="text-right">Cost</TableHead>
            <TableHead className="text-right">Tools</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.sessions.map((session) => (
            <TableRow key={session.session_id}>
              <TableCell className="max-w-48 truncate font-mono text-muted-foreground text-xs">
                {session.title ?? shortId(session.session_id)}
              </TableCell>
              <TableCell className="text-right">
                <span className="inline-flex items-center rounded-full bg-status-amber/20 px-2 py-0.5 font-medium text-status-amber text-xs">
                  {session.compaction_count}×
                </span>
              </TableCell>
              <TableCell className="text-right font-mono text-muted-foreground text-xs">
                {fmtTokens(session.total_tokens)}
              </TableCell>
              <TableCell className="text-right font-mono text-foreground text-xs">
                {fmtCost(session.cost_usd)}
              </TableCell>
              <TableCell className="text-right font-mono text-muted-foreground text-xs">
                {session.tool_count}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}
