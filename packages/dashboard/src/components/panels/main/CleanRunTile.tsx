import type React from 'react'
import type { RangePreset } from '@/lib/schemas'
import { Link } from '@tanstack/react-router'
import { useTokensSessions } from '@/hooks/useQueries'
import type { TokensSessionRow } from '@/lib/api'
import { fmtTokens, splitCwd } from '@/lib/format'

/** Penalty weights when computing the clean-run score. */
const COMPACTION_PENALTY = 3
/** Weight applied per tool error when scoring a session — lighter than {@link COMPACTION_PENALTY} since a single error is less disruptive than a context reset. */
const ERROR_PENALTY = 2

/**
 * Scores a session by useful output vs. friction. Compactions are weighted
 * higher than errors because a compaction is a full context reset — it
 * disrupts continuity in a way a single tool error does not.
 */
function cleanRunScore(session: TokensSessionRow): number {
  const compactions = session.compaction_count ?? 0
  const errors = session.error_count ?? 0
  return (
    session.effective_tokens /
    (1 + compactions * COMPACTION_PENALTY + errors * ERROR_PENALTY)
  )
}

/** Props for the "clean-run streak" tile on the main dashboard. */
export interface CleanRunTileProps {
  range?: Extract<RangePreset, '7d' | '30d'>
}

/**
 * KPI tile surfacing the session with the highest clean-run score: maximum
 * effective tokens with minimum compactions and errors. Surfaces sessions
 * that did substantial work without hitting context walls or making mistakes.
 */
export function CleanRunTile({
  range = '30d',
}: CleanRunTileProps): React.ReactElement {
  const { data, isLoading } = useTokensSessions(
    { range },
    { limit: 50, sort: 'effective' },
  )

  const session = data?.items
    .filter((row) => row.effective_tokens > 0)
    .reduce<TokensSessionRow | null>((best, row) => {
      if (best === null) return row
      return cleanRunScore(row) > cleanRunScore(best) ? row : best
    }, null)

  const compactions = session?.compaction_count ?? 0
  const errors = session?.error_count ?? 0

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
        Best clean run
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
            {fmtTokens(session.effective_tokens)}
          </div>
          <div className="mt-2 truncate font-mono text-foreground text-xs">
            {splitCwd(session.cwd).name === '—'
              ? 'unknown'
              : splitCwd(session.cwd).name}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            <span
              className={
                compactions === 0 ? 'text-status-green' : 'text-status-amber'
              }
            >
              {compactions} compaction{compactions !== 1 ? 's' : ''}
            </span>
            {' · '}
            <span
              className={errors === 0 ? 'text-status-green' : 'text-status-red'}
            >
              {errors} error{errors !== 1 ? 's' : ''}
            </span>
          </div>
        </Link>
      )}
    </div>
  )
}
