import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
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

function fmtCost(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n === 0) return '$0.00'
  if (n >= 1) return `$${n.toFixed(2)}`
  if (n >= 0.001) return `$${n.toFixed(3)}`
  return '<$0.001'
}

/**
 * Lists sessions that compacted 2+ times, signalling runaway context growth.
 * Hidden when the active window is a custom date range (the endpoint only
 * accepts named ranges) or when no qualifying sessions exist.
 */
export function CompactionCliffPanel({ query }: { query: TokensQuery }) {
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
              <TableCell className="max-w-48 truncate font-mono text-xs text-muted-foreground">
                {session.title ?? shortId(session.session_id)}
              </TableCell>
              <TableCell className="text-right">
                <span className="inline-flex items-center rounded-full bg-status-amber/20 px-2 py-0.5 text-xs font-medium text-status-amber">
                  {session.compaction_count}×
                </span>
              </TableCell>
              <TableCell className="text-right font-mono text-xs text-muted-foreground">
                {fmtTokens(session.total_tokens)}
              </TableCell>
              <TableCell className="text-right font-mono text-xs text-foreground">
                {fmtCost(session.cost_usd)}
              </TableCell>
              <TableCell className="text-right font-mono text-xs text-muted-foreground">
                {session.tool_count}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}
