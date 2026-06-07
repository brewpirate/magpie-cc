import { Link } from '@tanstack/react-router'
import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { usePageContext } from '@/components/pages/PageContext'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/Skeleton'
import { useSessions } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'
import type { SessionsResponse } from '@/lib/schemas'
import { relTime, shortCwd, shortId } from '@/lib/format'

/**
 * Props for {@link UnifiedFailures}. `id` (required) is the MagpieCardGrid
 * manifest key. The page-level account facet (issue #306, Phase 4) is no
 * longer a prop — the card reads it from page context (#338), so the failure
 * list narrows in step with the rest of the activity page automatically.
 */
export interface UnifiedFailuresProps {
  id: string
}

/** Body of the loaded card: list of error sessions (max 10) linking to detail. */
function UnifiedFailuresBody({
  data,
}: {
  data: SessionsResponse
}): React.ReactElement {
  const sessions = data.sessions ?? []
  if (sessions.length === 0) {
    return <EmptyState message="No error sessions" detail="Clean run!" />
  }
  return (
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
  )
}

/**
 * Activity-page panel listing the ten most recent sessions that
 * recorded any errors. Each row links into the session detail page for
 * drill-down. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function UnifiedFailures(
  props: UnifiedFailuresProps & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Page-scoped (#338): account facet comes from the activity page's
  // PageProvider, not a prop.
  const { account: accountId } = usePageContext()
  const failuresParams: Record<string, string> = {
    has_errors: 'true',
    limit: '10',
  }
  // `account` is now definite-nullable (`null` when no facet is set), so test
  // `!= null` — `accountId !== undefined` would wrongly pass `null` through.
  if (accountId != null) failuresParams.account_id = accountId
  const query = useSessions(failuresParams)

  return (
    <MagpieCard
      id={id}
      title="Sessions with Errors"
      defaultColSpan={12}
      defaultRowSpan={6}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="error sessions">
        {(loaded: SessionsResponse): React.ReactElement => (
          <UnifiedFailuresBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
