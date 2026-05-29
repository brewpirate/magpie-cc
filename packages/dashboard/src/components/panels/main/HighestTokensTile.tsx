import { Link } from '@tanstack/react-router'
import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useSessions } from '@/hooks/useQueries'
import { fmtCost, fmtTokens, splitCwd } from '@/lib/format'
import type { RangePreset, SessionsResponse } from '@/lib/schemas'

/** Props for the "highest-tokens session" tile on the main dashboard. */
export interface HighestTokensTileProps extends MagpieCardGridForwardedProps {
  /** Manifest key; required prop because MagpieCardGrid identifies
   *  children by `props.id`. */
  id: string
  /** Range filter — passed through to the underlying sessions query. */
  range?: Extract<RangePreset, '7d' | '30d' | 'all'>
}

/**
 * Body of the loaded tile: link wrapping the headline token count
 * and session metadata. Extracted so the {@link MagpieQueryCard}
 * render-prop sees non-null data.
 */
function HighestTokensBody({
  data,
}: {
  data: SessionsResponse
}): React.ReactElement {
  // Pick the first session with a non-zero token count so
  // empty/errored sessions don't claim the headline by default.
  const session = data.sessions.find((row) => row.total_tokens > 0)
  if (session == null) {
    return <EmptyState message="No sessions found." />
  }
  const projectName = splitCwd(session.cwd).name
  return (
    <Link
      to="/sessions/$id"
      params={{ id: session.session_id }}
      className="group block transition-colors"
    >
      <div className="font-semibold text-3xl text-foreground tabular-nums group-hover:text-primary">
        {fmtTokens(session.total_tokens)}
      </div>
      <div className="mt-2 truncate font-mono text-foreground text-xs">
        {projectName === '—' ? 'unknown' : projectName}
        <span className="ml-1.5 text-primary">
          {session.git_branch ?? 'HEAD'}
        </span>
      </div>
      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
        {fmtCost(session.cost_usd)}
        {session.error_count > 0 && (
          <>
            {' · '}
            <span className="text-status-red">{session.error_count} err</span>
          </>
        )}
      </div>
    </Link>
  )
}

/**
 * KPI tile surfacing the session with the highest total token
 * consumption in the window. Fetches the top 5 by `tokens_desc` and
 * picks the first with a non-zero token count so empty/errored
 * sessions don't win by default.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome
 * (title), {@link MagpieQueryCard} owns lifecycle. The link wrap
 * stays inside the body so the whole tile content is clickable.
 */
export function HighestTokensTile(
  props: HighestTokensTileProps,
): React.ReactElement {
  const { id, range = 'all', ...gridProps } = props
  const query = useSessions({
    sort: 'tokens_desc',
    limit: '5',
    range,
  })

  return (
    <MagpieCard id={id} title="Most Tokens" {...gridProps}>
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="highest tokens" />
        )}
      >
        {(loaded: SessionsResponse): React.ReactElement => (
          <HighestTokensBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
