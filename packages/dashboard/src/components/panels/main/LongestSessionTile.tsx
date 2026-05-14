import { Link } from '@tanstack/react-router'
import { useSessions } from '@/hooks/useQueries'
import { fmtTokens, splitCwd } from '@/lib/format'

const MS_PER_SECOND = 1_000
const MS_PER_MINUTE = 60 * MS_PER_SECOND
const MS_PER_HOUR = 60 * MS_PER_MINUTE

/**
 * Long-running session duration formatter. Sessions can run anywhere from
 * minutes to days; the unit picker drops seconds past the one-minute
 * boundary because at this scale seconds aren't informative.
 */
function formatDuration(
  startedAt: string | null,
  endedAt: string | null,
): string {
  if (startedAt == null || endedAt == null) return '—'
  const ms = Math.max(
    0,
    new Date(endedAt).getTime() - new Date(startedAt).getTime(),
  )
  if (ms < MS_PER_MINUTE) {
    return `${Math.round(ms / MS_PER_SECOND)}s`
  }
  if (ms < MS_PER_HOUR) {
    const minutes = Math.floor(ms / MS_PER_MINUTE)
    return `${minutes}m`
  }
  const hours = Math.floor(ms / MS_PER_HOUR)
  const minutes = Math.round((ms % MS_PER_HOUR) / MS_PER_MINUTE)
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

export interface LongestSessionTileProps {
  /** Range filter — passed through to the underlying sessions query. */
  range?: '7d' | '30d' | 'all'
}

/**
 * KPI tile surfacing the longest active session in the window. Fetches the
 * top 10 by `duration_desc` and picks the first with non-zero tokens, so
 * idle-but-long sessions (someone left it open over lunch) don't outrank
 * sessions that actually did long work. Defaults to `range='all'` because
 * an operator's most interesting long session is rarely in the last 30
 * days — multi-day historic runs are the outlier we want to surface. The
 * whole tile is a link into that session's overview.
 */
/** Sessions below this tokens-per-hour ratio are treated as "open but idle"
 *  and skipped. 500 catches 1 message every ~10 minutes, which is the
 *  loosest threshold that still excludes purely-walked-away sessions. */
const MIN_ACTIVITY_TOKENS_PER_HOUR = 500

const MS_PER_HOUR_FOR_RATIO = 60 * 60 * 1_000

export function LongestSessionTile({ range = 'all' }: LongestSessionTileProps) {
  const { data, isLoading } = useSessions({
    sort: 'duration_desc',
    limit: '15',
    range,
  })

  // Pick the first long session whose tokens-per-hour clears the activity
  // floor — beats the cruder `total_tokens > 0` filter which lets a 28-day
  // "session was left open" outrank an actual 5-day heavy run.
  const session = data?.sessions.find((row) => {
    if (row.total_tokens <= 0) return false
    if (row.started_at == null || row.ended_at == null) return false
    const durMs =
      new Date(row.ended_at).getTime() - new Date(row.started_at).getTime()
    if (durMs <= 0) return true // instant session — token count alone wins
    const tokensPerHour = row.total_tokens / (durMs / MS_PER_HOUR_FOR_RATIO)
    return tokensPerHour >= MIN_ACTIVITY_TOKENS_PER_HOUR
  })

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
        Longest session
      </span>

      {isLoading && (
        <p className="mt-2 font-mono text-muted-foreground text-xs">Loading…</p>
      )}

      {session == null && !isLoading && (
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No completed sessions found.
        </p>
      )}

      {session && (
        <Link
          to="/sessions/$id"
          params={{ id: session.session_id }}
          className="group mt-2 block transition-colors"
        >
          <div className="font-semibold text-3xl text-foreground tabular-nums group-hover:text-primary">
            {formatDuration(session.started_at, session.ended_at)}
          </div>
          <div className="mt-2 truncate font-mono text-foreground text-xs">
            {splitCwd(session.cwd).name === '—'
              ? 'unknown'
              : splitCwd(session.cwd).name}
            <span className="ml-1.5 text-primary">
              {session.git_branch ?? 'HEAD'}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {fmtTokens(session.total_tokens)} tokens
            {session.error_count > 0 && (
              <>
                {' · '}
                <span className="text-status-red">
                  {session.error_count} err
                </span>
              </>
            )}
          </div>
        </Link>
      )}
    </div>
  )
}
