import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectSessions } from '@/hooks/useQueries'

const SESSIONS_PER_PAGE = 20

function relTime(ts: string | null): string {
  if (!ts) return '—'
  const delta = Date.now() - new Date(ts).getTime()
  if (delta < 60_000) return `${Math.floor(delta / 1000)}s ago`
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`
  return `${Math.floor(delta / 86_400_000)}d ago`
}

function stopReasonBadge(
  reason: string | null | undefined,
  errorCount: number,
) {
  if (errorCount > 0)
    return <span className="text-status-red text-xs">{errorCount} err</span>
  if (!reason) return null
  if (reason === 'end_turn')
    return <span className="text-status-green text-xs">done</span>
  if (reason === 'max_tokens')
    return <span className="text-status-amber text-xs">trunc</span>
  return <span className="text-muted-foreground text-xs">{reason}</span>
}

/** Paginated session list for a project, linking to individual session detail pages. */
export function ProjectSessionsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const [page, setPage] = useState(1)
  const { data, isLoading } = useProjectSessions(hash, page, range)

  if (isLoading) return <SkeletonCard />

  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0
  const totalPages = Math.ceil(total / SESSIONS_PER_PAGE)

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Sessions</CardTitle>
          <span className="text-muted-foreground text-xs">{total} total</span>
        </div>
      </CardHeader>
      {sessions.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground text-xs">
          No sessions
        </p>
      ) : (
        <>
          <div className="divide-y divide-border">
            {sessions.map((session) => (
              <Link
                key={session.session_id}
                to="/sessions/$id"
                params={{ id: session.session_id }}
                className="flex items-center justify-between gap-2 py-2 text-xs hover:bg-muted/50"
              >
                <div className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-muted-foreground text-xs">
                    {session.title ?? session.session_id.slice(0, 8)}
                  </span>
                  {session.model && (
                    <span className="text-muted-foreground">
                      {session.model}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {stopReasonBadge(session.stop_reason, session.error_count)}
                  <span className="text-muted-foreground">
                    {relTime(session.started_at)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-muted-foreground">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
