import { Link } from '@tanstack/react-router'
import type { UseQueryResult } from '@tanstack/react-query'
import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useTokensSessions } from '@/hooks/useQueries'
import type { TokensSessionRow } from '@/lib/api'
import { fmtTokens, splitCwd } from '@/lib/format'
import type { RangePreset } from '@/lib/schemas'

/** Penalty weight per compaction in the clean-run score. */
const COMPACTION_PENALTY = 3
/**
 * Weight applied per tool error when scoring a session — lighter
 * than {@link COMPACTION_PENALTY} since a single error is less
 * disruptive than a context reset.
 */
const ERROR_PENALTY = 2

/**
 * Scores a session by useful output vs. friction. Compactions are
 * weighted higher than errors because a compaction is a full context
 * reset — it disrupts continuity in a way a single tool error does
 * not.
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
export interface CleanRunTileProps extends MagpieCardGridForwardedProps {
  /** Manifest key; required prop because MagpieCardGrid identifies
   *  children by `props.id`. */
  id: string
  /** Range filter — passed through to the underlying sessions query. */
  range?: Extract<RangePreset, '7d' | '30d'>
}

/**
 * Envelope returned by `useTokensSessions`. Locally declared because
 * the API surface returns an `items` array of {@link TokensSessionRow}
 * without a shared response wrapper in {@link `@helios/core`}.
 */
interface CleanRunResponse {
  items: TokensSessionRow[]
}

/**
 * Body of the loaded tile: picks the highest-scoring session and
 * renders the headline + session metadata wrapped in a Link.
 */
function CleanRunBody({
  data,
}: {
  data: CleanRunResponse
}): React.ReactElement {
  const session = data.items
    .filter((row) => row.effective_tokens > 0)
    .reduce<TokensSessionRow | null>((best, row) => {
      if (best === null) return row
      return cleanRunScore(row) > cleanRunScore(best) ? row : best
    }, null)

  if (session == null) {
    return <EmptyState message="No sessions found." />
  }

  const compactions = session.compaction_count ?? 0
  const errors = session.error_count ?? 0
  const projectName = splitCwd(session.cwd).name

  return (
    <Link
      to="/sessions/$id"
      params={{ id: session.session_id }}
      className="group block transition-colors"
    >
      <div className="font-semibold text-3xl text-foreground tabular-nums group-hover:text-primary">
        {fmtTokens(session.effective_tokens)}
      </div>
      <div className="mt-2 truncate font-mono text-foreground text-xs">
        {projectName === '—' ? 'unknown' : projectName}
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
  )
}

/**
 * KPI tile surfacing the session with the highest clean-run score:
 * maximum effective tokens with minimum compactions and errors.
 * Surfaces sessions that did substantial work without hitting
 * context walls or making mistakes.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function CleanRunTile(props: CleanRunTileProps): React.ReactElement {
  const { id, range = '30d', ...gridProps } = props
  // useTokensSessions returns an envelope without a shared schema;
  // cast through unknown to the locally-typed response.
  const query = useTokensSessions(
    { range },
    { limit: 50, sort: 'effective' },
  ) as unknown as UseQueryResult<CleanRunResponse, Error>

  return (
    <MagpieCard id={id} title="Best Clean Run" {...gridProps}>
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="clean run" />
        )}
      >
        {(loaded: CleanRunResponse): React.ReactElement => (
          <CleanRunBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
