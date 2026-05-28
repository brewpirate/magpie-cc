import { Link } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useSessions } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'
import { fmtK, relTime, shortCwd, shortId } from '@/lib/format'

/**
 * Maps a session's stop reason to a status text colour so the outcome column
 * reads at a glance: green for a clean turn end, amber for hitting the token
 * cap, red for anything error-flavoured, and muted for unknown/absent reasons.
 */
function stopReasonColor(reason: string | null): string {
  if (!reason) return 'text-muted-foreground'
  if (reason === 'end_turn') return 'text-status-green'
  if (reason === 'max_tokens') return 'text-status-amber'
  if (reason.includes('error')) return 'text-status-red'
  return 'text-muted-foreground'
}

/** Props for {@link SessionsTable}. `accountId` (issue #306, Phase 4)
 *  threads the page-level account facet through so the table reflects the
 *  same scope the rest of the page does. Undefined disables the filter. */
export interface SessionsTableProps {
  accountId?: string
}

/**
 * Paginated table of session history with token counts, model, outcome, and timestamps.
 */
export function SessionsTable({
  accountId,
}: SessionsTableProps = {}): React.ReactElement {
  const [page, setPage] = useState(0)
  const limit = 20
  const sessionsParams: Record<string, string> = {
    limit: String(limit),
    offset: String(page * limit),
  }
  if (accountId !== undefined) sessionsParams.account_id = accountId
  const { data, isLoading } = useSessions(sessionsParams)
  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0

  const sessionContent =
    sessions.length === 0 ? (
      <EmptyState message="No sessions" />
    ) : (
      <>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Title / CWD</TableHead>
              <TableHead className="text-right">Tokens</TableHead>
              <TableHead className="hidden text-right sm:table-cell">
                Model
              </TableHead>
              <TableHead className="text-right">Result</TableHead>
              <TableHead className="text-right">When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((session: Session) => (
              <TableRow
                key={session.session_id}
                className="group cursor-pointer hover:bg-muted/40"
              >
                <TableCell className="max-w-xs py-2 pr-4">
                  <Link
                    to="/sessions/$id"
                    params={{ id: session.session_id }}
                    className="block transition-colors hover:text-primary"
                  >
                    <p className="truncate text-foreground group-hover:text-primary">
                      {session.title ??
                        `session:${shortId(session.session_id)}`}
                    </p>
                    {session.cwd && (
                      <p className="truncate font-mono text-muted-foreground">
                        {shortCwd(session.cwd)}
                      </p>
                    )}
                  </Link>
                </TableCell>
                <TableCell className="text-right font-mono text-foreground tabular-nums">
                  {fmtK(session.total_tokens)}
                </TableCell>
                <TableCell className="hidden text-right font-mono text-muted-foreground sm:table-cell">
                  {session.model?.replace('claude-', '') ?? '—'}
                </TableCell>
                <TableCell
                  className={`text-right font-mono ${stopReasonColor(session.stop_reason)}`}
                >
                  {session.stop_reason ?? '—'}
                </TableCell>
                <TableCell className="text-right font-mono text-muted-foreground">
                  {relTime(session.started_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {total > limit && (
          <div className="mt-3 flex items-center justify-between border-border border-t pt-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={(): void => setPage((page) => page - 1)}
              className="font-mono text-muted-foreground text-xs hover:text-foreground disabled:opacity-30"
            >
              ← prev
            </button>
            <span className="text-muted-foreground text-xs">
              {page + 1} / {Math.ceil(total / limit)}
            </span>
            <button
              type="button"
              disabled={(page + 1) * limit >= total}
              onClick={(): void => setPage((page) => page + 1)}
              className="font-mono text-muted-foreground text-xs hover:text-foreground disabled:opacity-30"
            >
              next →
            </button>
          </div>
        )}
      </>
    )

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Sessions</CardTitle>
          <span className="font-mono text-muted-foreground text-xs">
            {total} total
          </span>
        </div>
      </CardHeader>
      {isLoading ? <SkeletonCard /> : sessionContent}
    </Card>
  )
}
