import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSkills } from '@/hooks/useQueries'

/**
 * The three autonomy levels a skill can be set to, ordered least-to-most
 * permissive. Drives the per-level tally rendered by this card.
 */
const AUTONOMY_LEVELS = ['ask', 'auto', 'deny'] as const

/**
 * Summary card showing count of skills at each autonomy level (ask/auto/deny).
 */
export function SkillCostCard(): React.ReactElement {
  const { data, isLoading } = useSkills()
  if (isLoading) return <SkeletonCard />
  const skills = data?.skills ?? []
  const byAutonomy = skills.reduce(
    (accumulator: Record<string, number>, skill) => {
      accumulator[skill.autonomy_level] =
        (accumulator[skill.autonomy_level] ?? 0) + 1
      return accumulator
    },
    {},
  )

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Skill Autonomy</CardTitle>
      </CardHeader>
      {skills.length === 0 ? (
        <EmptyState message="No skills" />
      ) : (
        <div className="mt-2 flex gap-4">
          {AUTONOMY_LEVELS.map((level) => {
            const levelColorMap: Record<string, string> = {
              deny: 'text-status-red',
              auto: 'text-primary',
              ask: 'text-status-amber',
            }
            const levelColor = levelColorMap[level] ?? 'text-foreground'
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
      )}
    </Card>
  )
}
