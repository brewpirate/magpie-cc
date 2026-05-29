import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { cn } from '@/components/ui/utils'
import { useProjectDetail } from '@/hooks/useQueries'
import { fmtCost, fmtDuration, fmtTokens, relTime } from '@/lib/format'
import type { ProjectDetail } from '@/lib/schemas'
import { effectiveTokensTone, latencyTone } from '@/lib/tone'

/**
 * Count-based tone for the error tile — a raw count, not a rate, so it has
 * its own tiny ladder rather than reusing `errorRateTone`.
 */
function errorCountTone(count: number): string {
  if (count >= 10) return 'text-status-red'
  if (count >= 1) return 'text-status-amber'
  return 'text-muted-foreground'
}

/**
 * One labelled metric box in the KPI strip (a kicker label over a value).
 * The optional `tone` lets the caller color the value via one of the
 * tone helpers so good/bad numbers read at a glance.
 */
function StatTile({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: string
}): React.ReactElement {
  return (
    <div className="rounded-card border border-border bg-muted/30 px-3 py-2">
      <span className="kicker">{label}</span>
      <p
        className={cn(
          'mt-0.5 font-bold font-mono text-lg tabular-nums leading-none',
          tone ?? 'text-foreground',
        )}
      >
        {value}
      </p>
    </div>
  )
}

/**
 * Headline effective-tokens block rendered in MagpieCard's actions
 * slot. Tone-coded against the project's effective-token volume so
 * the chrome carries the headline signal.
 */
function EffectiveTokensActions({
  effectiveTokens,
}: {
  effectiveTokens: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={cn(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          effectiveTokensTone(effectiveTokens),
        )}
      >
        {fmtTokens(effectiveTokens)}
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        effective tokens
      </p>
    </div>
  )
}

/** Body of the loaded card: 4-tile KPI strip. */
function ProjectKpiBody({ data }: { data: ProjectDetail }): React.ReactElement {
  const hasCost = data.cost_usd > 0
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <StatTile label="Sessions" value={String(data.session_count)} />
      <StatTile
        label="Cost"
        value={hasCost ? fmtCost(data.cost_usd) : '—'}
        tone={hasCost ? 'text-foreground' : 'text-muted-foreground'}
      />
      <StatTile
        label="Errors"
        value={String(data.error_count)}
        tone={errorCountTone(data.error_count)}
      />
      <StatTile
        label="P95 Tool"
        value={fmtDuration(data.p95_tool_ms)}
        tone={latencyTone(data.p95_tool_ms)}
      />
    </div>
  )
}

/**
 * Projects-page overview card: hero effective-token count in chrome,
 * supporting stat tiles (sessions, cost, errors, p95 tool latency) in
 * body. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function ProjectKpiStrip(
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
  const query = useProjectDetail(hash, range)
  const { data } = query

  const subtitle = data
    ? `${data.session_count} session${data.session_count === 1 ? '' : 's'} · last active ${relTime(data.last_active_at)}`
    : undefined
  const actions =
    data !== undefined ? (
      <EffectiveTokensActions effectiveTokens={data.effective_tokens} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Project overview"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={4}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="project overview" />
        )}
      >
        {(loaded: ProjectDetail): React.ReactElement => (
          <ProjectKpiBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
