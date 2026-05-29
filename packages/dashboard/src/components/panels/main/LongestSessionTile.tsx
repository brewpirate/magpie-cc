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
import {
  MS_PER_HOUR,
  durationMs,
  fmtSpan,
  fmtTokens,
  splitCwd,
} from '@/lib/format'
import type { RangePreset, SessionsResponse } from '@/lib/schemas'

/**
 * Sessions below this tokens-per-hour ratio are treated as "open but
 * idle" and skipped. 500 catches 1 message every ~10 minutes, which
 * is the loosest threshold that still excludes purely-walked-away
 * sessions.
 */
const MIN_ACTIVITY_TOKENS_PER_HOUR = 500

/**
 * Props for the "longest active session" tile on the main dashboard.
 * Filters out walked-away sessions via {@link MIN_ACTIVITY_TOKENS_PER_HOUR}.
 */
export interface LongestSessionTileProps extends MagpieCardGridForwardedProps {
  /** Manifest key; required prop because MagpieCardGrid identifies
   *  children by `props.id`. */
  id: string
  /** Range filter — passed through to the underlying sessions query. */
  range?: Extract<RangePreset, '7d' | '30d' | 'all'>
}

/**
 * Body of the loaded tile: link wrapping the headline duration and
 * session metadata. Picks the first session whose tokens-per-hour
 * clears the activity floor — beats the cruder `total_tokens > 0`
 * filter which lets a 28-day "session was left open" outrank an
 * actual 5-day heavy run.
 */
function LongestSessionBody({
  data,
}: {
  data: SessionsResponse
}): React.ReactElement {
  const session = data.sessions.find((row) => {
    if (row.total_tokens <= 0) return false
    const durMs = durationMs(row.started_at, row.ended_at)
    if (durMs == null) return false
    if (durMs <= 0) return true // instant session — token count alone wins
    const tokensPerHour = row.total_tokens / (durMs / MS_PER_HOUR)
    return tokensPerHour >= MIN_ACTIVITY_TOKENS_PER_HOUR
  })
  if (session == null) {
    return <EmptyState message="No completed sessions found." />
  }
  const projectName = splitCwd(session.cwd).name
  return (
    <Link
      to="/sessions/$id"
      params={{ id: session.session_id }}
      className="group block transition-colors"
    >
      <div className="font-semibold text-3xl text-foreground tabular-nums group-hover:text-primary">
        {fmtSpan(session.started_at, session.ended_at)}
      </div>
      <div className="mt-2 truncate font-mono text-foreground text-xs">
        {projectName === '—' ? 'unknown' : projectName}
        <span className="ml-1.5 text-primary">
          {session.git_branch ?? 'HEAD'}
        </span>
      </div>
      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
        {fmtTokens(session.total_tokens)} tokens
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
 * KPI tile surfacing the longest active session in the window.
 * Fetches the top 15 by `duration_desc` and picks the first whose
 * tokens-per-hour clears the activity floor, so idle-but-long
 * sessions (someone left it open over lunch) don't outrank sessions
 * that actually did long work. Defaults to `range='all'` because an
 * operator's most interesting long session is rarely in the last 30
 * days — multi-day historic runs are the outlier we want to surface.
 * The whole body is a link into that session's overview.
 */
export function LongestSessionTile(
  props: LongestSessionTileProps,
): React.ReactElement {
  const { id, range = 'all', ...gridProps } = props
  const query = useSessions({
    sort: 'duration_desc',
    limit: '15',
    range,
  })

  return (
    <MagpieCard id={id} title="Longest Session" {...gridProps}>
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="longest session" />
        )}
      >
        {(loaded: SessionsResponse): React.ReactElement => (
          <LongestSessionBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
