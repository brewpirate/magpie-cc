import { Link } from '@tanstack/react-router'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { useProjectCardScope } from './useProjectCardScope'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useProjectSessions } from '@/hooks/useQueries'
import { fmtTokens, relTime, shortId, shortModel } from '@/lib/format'
import { effectiveTokensTone } from '@/lib/tone'

/** How many sessions this card shows per page before the "show more" control paginates. */
const SESSIONS_PER_PAGE = 20

/**
 * Picks the small status badge shown next to a session row: an error
 * count takes priority over the stop reason, then known reasons map to
 * friendly labels ("done", "truncated"), and any other reason falls back
 * to its raw value. Returns null when there is nothing worth flagging.
 */
function stopReasonBadge(
  reason: string | null | undefined,
  errorCount: number,
): React.ReactElement | null {
  if (errorCount > 0)
    return (
      <Badge color="red" className="h-4 px-1 text-xs">
        {errorCount} err
      </Badge>
    )
  if (!reason) return null
  if (reason === 'end_turn')
    return (
      <Badge color="green" className="h-4 px-1 text-xs">
        done
      </Badge>
    )
  if (reason === 'max_tokens')
    return (
      <Badge color="amber" className="h-4 px-1 text-xs">
        truncated
      </Badge>
    )
  return (
    <span className="font-mono text-muted-foreground text-xs">{reason}</span>
  )
}

/**
 * Projects-page paginated session list with tone-coded effective-token
 * counts, model + git-branch hints, and an outcome badge per row.
 * Lifecycle stays inline because the loaded body owns local `page`
 * state the wrapper can't see; chrome (title + top-session-eff) sits
 * in {@link MagpieCard}.
 */
export function ProjectSessionsCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped (#338): hash + range come from the project PageProvider.
  const { hash, range } = useProjectCardScope()
  const [page, setPage] = useState(1)
  const { data, isLoading, isError, error } = useProjectSessions(
    hash,
    page,
    range,
  )
  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0
  const totalPages = Math.ceil(total / SESSIONS_PER_PAGE)
  const top =
    sessions.length > 0
      ? sessions.reduce((max, session) =>
          (session.effective_tokens ?? 0) > (max.effective_tokens ?? 0)
            ? session
            : max,
        )
      : null

  const subtitle = data
    ? `${total} total` +
      (total > SESSIONS_PER_PAGE ? ` · page ${page} of ${totalPages || 1}` : '')
    : undefined
  const headlineActions = top ? (
    <div className="text-right">
      <p
        className={mergeClassNames(
          'text-display',
          effectiveTokensTone(top.effective_tokens ?? 0),
        )}
      >
        {fmtTokens(top.effective_tokens ?? 0)}
      </p>
      <p className="mt-0.5 font-sans text-muted-foreground text-xs">
        top session eff
      </p>
    </div>
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Sessions"
      subtitle={subtitle}
      actions={headlineActions}
      defaultColSpan={12}
      defaultRowSpan={2}
      {...gridProps}
    >
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState error={error} label="project sessions" />}
      {!(isLoading || isError) && sessions.length === 0 && (
        <EmptyState message="No sessions" />
      )}
      {!(isLoading || isError) && sessions.length > 0 && (
        <>
          <div className="-mx-2 overflow-auto px-2">
            <table className="w-full caption-bottom border-separate border-spacing-0 text-xs tabular-nums">
              <thead>
                <tr>
                  <th className="sticky top-0 z-10 bg-card px-2 pb-2 text-left font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider">
                    Session
                  </th>
                  <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-left font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider sm:table-cell">
                    Model
                  </th>
                  <th className="sticky top-0 z-10 whitespace-nowrap bg-card px-2 pb-2 text-right font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider">
                    Effective
                  </th>
                  <th className="sticky top-0 z-10 whitespace-nowrap bg-card px-2 pb-2 text-right font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider">
                    Outcome
                  </th>
                  <th className="sticky top-0 z-10 whitespace-nowrap bg-card px-2 pb-2 text-right font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider">
                    When
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((session, rowIndex) => {
                  const zebra = rowIndex % 2 === 1
                  const eff = session.effective_tokens ?? 0
                  return (
                    <tr
                      key={session.session_id}
                      className={mergeClassNames(
                        'transition-colors hover:bg-muted/40',
                        zebra && 'bg-background/40',
                      )}
                    >
                      <td className="max-w-xs px-2 py-1.5 align-top">
                        <Link
                          to="/sessions/$id"
                          params={{ id: session.session_id }}
                          className="block min-w-0"
                        >
                          <div className="truncate font-mono text-foreground">
                            {session.title ?? shortId(session.session_id)}
                          </div>
                          {session.git_branch && (
                            <div className="truncate font-mono text-muted-foreground text-xs">
                              {session.git_branch}
                            </div>
                          )}
                        </Link>
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-1.5 font-mono text-muted-foreground sm:table-cell">
                        {shortModel(session.model)}
                      </td>
                      <td
                        className={mergeClassNames(
                          'whitespace-nowrap px-2 py-1.5 text-right font-mono',
                          effectiveTokensTone(eff),
                        )}
                      >
                        {fmtTokens(eff)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right">
                        {stopReasonBadge(
                          session.stop_reason,
                          session.error_count ?? 0,
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-muted-foreground">
                        {relTime(session.started_at)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="mt-3 flex items-center justify-between border-border border-t pt-3 font-mono text-xs">
              <span className="text-muted-foreground uppercase tracking-wider">
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
                >
                  <ChevronUp size={10} className="-rotate-90" /> prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() =>
                    setPage((current) => Math.min(totalPages, current + 1))
                  }
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
                >
                  next <ChevronDown size={10} className="-rotate-90" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </MagpieCard>
  )
}
