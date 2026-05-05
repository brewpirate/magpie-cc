import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSessions } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'
import { fmtK, relTime } from '@/lib/format'

function stopReasonColor(r: string | null): string {
  if (!r) return 'text-muted-foreground'
  if (r === 'end_turn') return 'text-status-green'
  if (r === 'max_tokens') return 'text-status-amber'
  if (r.includes('error')) return 'text-status-red'
  return 'text-muted-foreground'
}

/**
 * Paginated table of session history with token counts, model, outcome, and timestamps.
 */
export function SessionsTable() {
  const [page, setPage] = useState(0)
  const limit = 20
  const { data, isLoading } = useSessions({
    limit: String(limit),
    offset: String(page * limit),
  })
  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0

  const sessionContent =
    sessions.length === 0 ? (
      <EmptyState message="No sessions" />
    ) : (
      <>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-border border-b text-muted-foreground">
                <th className="py-2 text-left font-mono font-normal">
                  Title / CWD
                </th>
                <th className="py-2 text-right font-mono font-normal">
                  Tokens
                </th>
                <th className="hidden py-2 text-right font-mono font-normal sm:table-cell">
                  Model
                </th>
                <th className="py-2 text-right font-mono font-normal">
                  Result
                </th>
                <th className="py-2 text-right font-mono font-normal">When</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s: Session) => (
                <tr
                  key={s.session_id}
                  className="group cursor-pointer border-border/40 border-b transition-colors hover:bg-muted/40"
                >
                  <td className="max-w-xs py-2 pr-4">
                    <Link
                      to="/sessions/$id"
                      params={{ id: s.session_id }}
                      className="block transition-colors hover:text-primary"
                    >
                      <p className="truncate text-foreground group-hover:text-primary">
                        {s.title ?? `session:${s.session_id.slice(0, 8)}`}
                      </p>
                      {s.cwd && (
                        <p className="truncate font-mono text-muted-foreground">
                          {s.cwd.replace(/^\/(?:home|Users)\/[^/]+/, '~')}
                        </p>
                      )}
                    </Link>
                  </td>
                  <td className="text-right font-mono text-foreground tabular-nums">
                    {fmtK(s.total_tokens)}
                  </td>
                  <td className="hidden text-right font-mono text-muted-foreground sm:table-cell">
                    {s.model?.replace('claude-', '') ?? '—'}
                  </td>
                  <td
                    className={`text-right font-mono ${stopReasonColor(s.stop_reason)}`}
                  >
                    {s.stop_reason ?? '—'}
                  </td>
                  <td className="text-right font-mono text-muted-foreground">
                    {relTime(s.started_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > limit && (
          <div className="mt-3 flex items-center justify-between border-border border-t pt-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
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
              onClick={() => setPage((p) => p + 1)}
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
