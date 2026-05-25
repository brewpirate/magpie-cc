import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSkills } from '@/hooks/useQueries'

/**
 * Shows description coverage and trigger-phrase coverage across all skills,
 * with a warning when coverage is below 80%.
 */
export function ContextHealthCard(): React.ReactElement {
  const { data, isLoading } = useSkills()
  if (isLoading) return <SkeletonCard />
  const skills = data?.skills ?? []
  const withDesc = skills.filter((skill) => skill.description).length
  const withTrigger = skills.filter((skill) => skill.user_invocable).length
  const pct =
    skills.length > 0 ? Math.round((withDesc / skills.length) * 100) : 0
  let pctBarColor = 'bg-status-red'
  if (pct >= 80) pctBarColor = 'bg-status-green'
  else if (pct >= 50) pctBarColor = 'bg-status-amber'

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Context Health</CardTitle>
      </CardHeader>
      {skills.length === 0 ? (
        <EmptyState message="No skills" />
      ) : (
        <div className="mt-2 space-y-3">
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-muted-foreground">
                Description coverage
              </span>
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
          {pct < 80 && (
            <p className="mt-1 text-status-amber text-xs">
              {skills.length - withDesc} skill
              {skills.length - withDesc !== 1 ? 's' : ''} missing description —
              context quality may be lower.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}
