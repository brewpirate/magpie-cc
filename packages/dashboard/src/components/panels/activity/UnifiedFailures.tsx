import { Link } from '@tanstack/react-router'
import type React from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSessions } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'
import { relTime, shortCwd, shortId } from '@/lib/format'

/**
 * Lists the 10 most recent sessions that had errors, linking to session detail.
 */
export function UnifiedFailures(): React.ReactElement {
  const { data, isLoading } = useSessions({ has_errors: 'true', limit: '10' })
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
          {sessions.map((s: Session) => (
            <Link
              key={s.session_id}
              to="/sessions/$id"
              params={{ id: s.session_id }}
              className="group flex items-center gap-3 border-border/40 border-b py-1.5 transition-colors hover:bg-muted/40"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-foreground text-xs group-hover:text-primary">
                  {s.title ?? `session:${shortId(s.session_id)}`}
                </p>
                {s.cwd && (
                  <p className="truncate font-mono text-muted-foreground text-xs">
                    {shortCwd(s.cwd)}
                  </p>
                )}
              </div>
              <Badge color="red">{s.error_count} err</Badge>
              <span className="font-mono text-muted-foreground text-xs">
                {relTime(s.started_at)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </Card>
  )
}
