import { Link } from '@tanstack/react-router'
import type { RangePreset } from '@/lib/schemas'
import type React from 'react'
import { useSessions } from '@/hooks/useQueries'
import { fmtCost, fmtTokens, splitCwd } from '@/lib/format'

/** Props for the "highest-tokens session" tile on the main dashboard. */
export interface HighestTokensTileProps {
  /** Range filter — passed through to the underlying sessions query. */
  range?: Extract<RangePreset, '7d' | '30d' | 'all'>
}

/**
 * KPI tile surfacing the session with the highest total token consumption in
 * the window. Fetches the top 5 by `tokens_desc` and picks the first with a
 * non-zero token count so empty/errored sessions don't win by default.
 */
export function HighestTokensTile({
  range = 'all',
}: HighestTokensTileProps): React.ReactElement {
  const { data, isLoading } = useSessions({
    sort: 'tokens_desc',
    limit: '5',
    range,
  })

  const session = data?.sessions.find((row) => row.total_tokens > 0)

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
        Most tokens
      </span>

      {isLoading && (
        <p className="mt-2 font-mono text-muted-foreground text-xs">Loading…</p>
      )}

      {session == null && !isLoading && (
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No sessions found.
        </p>
      )}

      {session && (
        <Link
          to="/sessions/$id"
          params={{ id: session.session_id }}
          className="group mt-2 block transition-colors"
        >
          <div className="font-semibold text-3xl text-foreground tabular-nums group-hover:text-primary">
            {fmtTokens(session.total_tokens)}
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
            {fmtCost(session.cost_usd)}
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
