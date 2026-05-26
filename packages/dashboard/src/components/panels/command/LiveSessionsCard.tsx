import { Link } from '@tanstack/react-router'
import type React from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useLiveSessions } from '@/hooks/useQueries'
import {
  fmtCost,
  fmtSpan,
  fmtTokens,
  relTime,
  shortCwd,
  shortId,
  shortModel,
  splitCwd,
} from '@/lib/format'

/**
 * Command-page card listing currently-active Claude Code sessions
 * (polls `/api/sessions/live` on a short interval). Links into each
 * session's detail page for triage.
 */
export function LiveSessionsCard(): React.ReactElement {
  const { data, isLoading } = useLiveSessions()
  const sessions = data?.sessions ?? []

  const sessionContent =
    sessions.length === 0 ? (
      <EmptyState
        message="No active sessions"
        detail="Start a Claude Code session to see it here."
      />
    ) : (
      <div className="space-y-2">
        {sessions.map((session) => {
          const cwd = splitCwd(session.cwd)
          const projectLeaf = cwd.name === '—' ? 'unknown' : cwd.name
          const title = session.user_title ?? session.title ?? null
          return (
            <Link
              key={session.session_id}
              to="/sessions/$id"
              params={{ id: session.session_id }}
              className={cn(
                'group block rounded-lg border border-border border-l-2 border-l-status-green/70 bg-card/40 px-4 py-3 transition-colors hover:border-border/80 hover:bg-card/70',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-semibold text-foreground text-sm">
                    {projectLeaf}
                  </span>
                  <Badge color="green" className="gap-1.5">
                    <span className="size-1.5 animate-pulse rounded-full bg-status-green" />
                    Active
                  </Badge>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  <span className="text-muted-foreground/60">started </span>
                  {relTime(session.started_at)}
                </span>
              </div>

              <div className="mt-1.5 flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 font-mono text-status-green text-xs">
                  {session.git_branch ?? 'HEAD'}
                </span>
                {title != null && (
                  <span className="truncate text-foreground text-sm group-hover:text-primary">
                    {title}
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-muted-foreground text-xs">
                <span className="text-status-green">
                  {fmtSpan(session.started_at, null)}
                </span>
                <span>{fmtTokens(session.total_tokens)} tok</span>
                <span>{shortModel(session.model)}</span>
                {session.cost_usd != null && (
                  <span>{fmtCost(session.cost_usd)}</span>
                )}
                {session.error_count > 0 && (
                  <span className="text-status-red">
                    {session.error_count} err
                  </span>
                )}
                <span className="text-muted-foreground/60">
                  {shortId(session.session_id)}
                </span>
                {session.current_tool != null && (
                  <Badge color="cyan">{session.current_tool}</Badge>
                )}
              </div>

              <div className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground/70">
                {shortCwd(session.cwd)}
              </div>
            </Link>
          )
        })}
      </div>
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Live Sessions</CardTitle>
      </CardHeader>
      {isLoading ? <Skeleton className="h-20" /> : sessionContent}
    </Card>
  )
}
