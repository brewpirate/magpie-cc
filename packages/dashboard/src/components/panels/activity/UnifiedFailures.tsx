import { Link } from '@tanstack/react-router'
import type React from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSessions } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'
import { relTime, shortCwd, shortId } from '@/lib/format'

/** Props for {@link UnifiedFailures}. `accountId` (issue #306, Phase 4)
 *  threads the page-level account facet so the failure list narrows in
 *  step with the rest of the activity page. */
export interface UnifiedFailuresProps {
  accountId?: string
}

/**
 * Lists the 10 most recent sessions that had errors, linking to session detail.
 */
export function UnifiedFailures({
  accountId,
}: UnifiedFailuresProps = {}): React.ReactElement {
  const failuresParams: Record<string, string> = {
    has_errors: 'true',
    limit: '10',
  }
  if (accountId !== undefined) failuresParams.account_id = accountId
  const { data, isLoading } = useSessions(failuresParams)
  const sessions = data?.sessions ?? []

  if (isLoading) return <SkeletonCard />

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sessions with Errors</CardTitle>
      </CardHeader>
      {sessions.length === 0 ? (
        <EmptyState message="No error sessions" detail="Clean run!" />
      ) : (
        <div className="space-y-1">
          {sessions.map((session: Session) => (
            <Link
              key={session.session_id}
              to="/sessions/$id"
              params={{ id: session.session_id }}
              className="group flex items-center gap-3 border-border/40 border-b py-1.5 transition-colors hover:bg-muted/40"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-foreground text-xs group-hover:text-primary">
                  {session.title ?? `session:${shortId(session.session_id)}`}
                </p>
                {session.cwd && (
                  <p className="truncate font-mono text-muted-foreground text-xs">
                    {shortCwd(session.cwd)}
                  </p>
                )}
              </div>
              <Badge color="red">{session.error_count} err</Badge>
              <span className="font-mono text-muted-foreground text-xs">
                {relTime(session.started_at)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </Card>
  )
}
