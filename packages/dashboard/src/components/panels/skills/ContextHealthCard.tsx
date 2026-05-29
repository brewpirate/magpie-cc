import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useSkills } from '@/hooks/useQueries'
import type { SkillsResponse } from '@/lib/api'

/**
 * Coverage threshold above which the description-coverage bar tones
 * green, indicating skills are healthy. Below the amber threshold
 * the bar tones red and a warning row appears in the body.
 */
const COVERAGE_GREEN_THRESHOLD_PERCENT = 80

/**
 * Below this threshold the description-coverage bar tones red rather
 * than amber. Cutoff lives in a named constant so the bar's
 * traffic-light behaviour is documented at one site.
 */
const COVERAGE_AMBER_THRESHOLD_PERCENT = 50

/** Body of the loaded card: coverage bar + trigger row + warning. */
function ContextHealthBody({
  data,
}: {
  data: SkillsResponse
}): React.ReactElement {
  const skills = data.skills ?? []
  if (skills.length === 0) {
    return <EmptyState message="No skills" />
  }
  const withDesc = skills.filter((skill) => skill.description).length
  const withTrigger = skills.filter((skill) => skill.user_invocable).length
  const pct = Math.round((withDesc / skills.length) * 100)
  let pctBarColor = 'bg-status-red'
  if (pct >= COVERAGE_GREEN_THRESHOLD_PERCENT) pctBarColor = 'bg-status-green'
  else if (pct >= COVERAGE_AMBER_THRESHOLD_PERCENT)
    pctBarColor = 'bg-status-amber'

  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 flex justify-between text-xs">
          <span className="text-muted-foreground">Description coverage</span>
          <span className="font-mono text-foreground">
            {withDesc}/{skills.length}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full transition-all ${pctBarColor}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">Trigger phrases</span>
        <span className="font-mono text-foreground">
          {withTrigger}/{skills.length}
        </span>
      </div>
      {pct < COVERAGE_GREEN_THRESHOLD_PERCENT && (
        <p className="mt-1 text-status-amber text-xs">
          {skills.length - withDesc} skill
          {skills.length - withDesc !== 1 ? 's' : ''} missing description —
          context quality may be lower.
        </p>
      )}
    </div>
  )
}

/**
 * Skills-page card showing description-coverage and trigger-phrase
 * coverage across the registered skills, with a warning row when
 * description coverage falls below
 * {@link COVERAGE_GREEN_THRESHOLD_PERCENT}. Composes the Magpie card
 * system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function ContextHealthCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const query = useSkills()

  return (
    <MagpieCard
      id={id}
      title="Context Health"
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="context health" />
        )}
      >
        {(loaded: SkillsResponse): React.ReactElement => (
          <ContextHealthBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
