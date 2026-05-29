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
 * The three autonomy levels a skill can be set to, ordered least-to-most
 * permissive. Drives the per-level tally rendered by this card.
 */
const AUTONOMY_LEVELS = ['ask', 'auto', 'deny'] as const

/**
 * Maps each autonomy level to its status colour so the tally readout
 * carries the policy signal at a glance — red for deny, amber for ask,
 * primary for auto.
 */
const LEVEL_COLOR: Record<string, string> = {
  deny: 'text-status-red',
  auto: 'text-primary',
  ask: 'text-status-amber',
}

/** Body of the loaded card: per-autonomy-level tallies + total. */
function SkillCostBody({ data }: { data: SkillsResponse }): React.ReactElement {
  const skills = data.skills ?? []
  if (skills.length === 0) {
    return <EmptyState message="No skills" />
  }
  const byAutonomy = skills.reduce(
    (accumulator: Record<string, number>, skill) => {
      accumulator[skill.autonomy_level] =
        (accumulator[skill.autonomy_level] ?? 0) + 1
      return accumulator
    },
    {},
  )

  return (
    <div className="flex gap-4">
      {AUTONOMY_LEVELS.map((level) => {
        const levelColor = LEVEL_COLOR[level] ?? 'text-foreground'
        return (
          <div key={level} className="flex flex-col">
            <span className="kicker">{level}</span>
            <span className={`font-bold font-mono text-2xl ${levelColor}`}>
              {byAutonomy[level] ?? 0}
            </span>
          </div>
        )
      })}
      <div className="ml-auto flex flex-col text-right">
        <span className="kicker">total</span>
        <span className="font-bold font-mono text-2xl text-foreground">
          {skills.length}
        </span>
      </div>
    </div>
  )
}

/**
 * Skills-page summary card showing count of skills at each autonomy
 * level (ask/auto/deny) plus the total. Composes the Magpie card
 * system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function SkillCostCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const query = useSkills()

  return (
    <MagpieCard
      id={id}
      title="Skill Autonomy"
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="skill autonomy" />
        )}
      >
        {(loaded: SkillsResponse): React.ReactElement => (
          <SkillCostBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
