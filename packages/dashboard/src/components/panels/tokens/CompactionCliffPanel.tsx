import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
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
import type { CompactionCliffResponse } from '@/lib/schemas'

/**
 * Local cost formatter that keeps sub-cent figures legible (3 decimals
 * down to a "<$0.001" floor) so the per-session compaction costs in
 * this table don't all collapse to "$0.00".
 */
function fmtCost(value: number | null | undefined): string {
  if (value == null) return '—'
  if (value === 0) return '$0.00'
  if (value >= 1) return `$${value.toFixed(2)}`
  if (value >= 0.001) return `$${value.toFixed(3)}`
  return '<$0.001'
}

/** Body of the loaded card: per-session compaction table. */
function CompactionCliffBody({
  data,
}: {
  data: CompactionCliffResponse
}): React.ReactElement {
  if (data.sessions.length === 0) {
    return <EmptyState message="No multi-compaction sessions in this window" />
  }
  return (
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
  )
}

/**
 * Lists sessions that compacted 2+ times, signalling runaway context
 * growth. Hidden by the parent route when the active window is a
 * custom date range (the endpoint only accepts named ranges).
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function CompactionCliffPanel(
  props: { id: string; query: TokensQuery } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, query: tokensQuery, ...gridProps } = props
  // The endpoint only accepts named ranges (a `from`/`to` window
  // would hit the wrong query shape on the server). Fall back to
  // '7d' when the active window is custom — the body renders an
  // empty state in that case rather than the panel disappearing
  // entirely (so the operator can still see the affordance and
  // hide it themselves via the chrome controls).
  const resolvedRange = 'range' in tokensQuery ? tokensQuery.range : '7d'
  const isCustomWindow = !('range' in tokensQuery)
  const query = useCompactionCliff(resolvedRange)

  return (
    <MagpieCard
      id={id}
      title="Compaction cliff"
      subtitle="Sessions that hit context limits and compacted 2+ times — signal of runaway context growth."
      defaultColSpan={2}
      {...gridProps}
    >
      {isCustomWindow ? (
        <EmptyState
          message="Custom date range"
          detail="Compaction cliff requires a named range (today/24h/7d/30d). Switch back to a preset to see this data."
        />
      ) : (
        <MagpieQueryCard
          query={query}
          errorFallback={(error: Error): React.ReactElement => (
            <ErrorState error={error} label="compaction cliff" />
          )}
        >
          {(loaded: CompactionCliffResponse): React.ReactElement => (
            <CompactionCliffBody data={loaded} />
          )}
        </MagpieQueryCard>
      )}
    </MagpieCard>
  )
}
