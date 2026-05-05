import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSkillHealth } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

function fmtMs(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

/**
 * Horizontal bar chart showing hook fire counts, failure counts, and average
 * duration per skill. Complements HookActivityCard (which shows fires-per-day)
 * by surfacing per-skill health: which skills fail most, which are slowest.
 */
export function SkillHealthCard({ range = '7d' }: { range?: Range }) {
  const { data, isLoading } = useSkillHealth(range)

  if (isLoading) return <SkeletonCard />

  const skills = data?.skills ?? []
  if (skills.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Skill Health</CardTitle>
        </CardHeader>
        <EmptyState
          message="No skill data"
          detail="No hook_execution_start events with skill_name."
        />
      </Card>
    )
  }

  const maxFires = skills[0]?.fires ?? 1

  return (
    <Card>
      <CardHeader>
        <CardTitle>Skill Health</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {skills.length} skill{skills.length > 1 ? 's' : ''}
        </span>
      </CardHeader>
      <div className="space-y-2">
        {skills.slice(0, 12).map((skill) => {
          const fireWidth = Math.round((skill.fires / maxFires) * 100)
          const errorWidth =
            skill.fires > 0
              ? Math.round((skill.failures / skill.fires) * 100)
              : 0
          const hasErrors = skill.failures > 0
          return (
            <div key={skill.skill_name} className="space-y-0.5">
              <div className="flex items-center justify-between text-xs">
                <span className="max-w-[60%] truncate font-mono text-text">
                  {skill.skill_name}
                </span>
                <div className="flex items-center gap-3 text-text-subtle">
                  {hasErrors && (
                    <span className="font-mono text-status-red">
                      {skill.failures} fail
                    </span>
                  )}
                  <span className="font-mono">{fmtMs(skill.avg_ms)}</span>
                  <span className="font-mono">{skill.fires}×</span>
                </div>
              </div>
              <div className="relative h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${fireWidth}%` }}
                />
                {errorWidth > 0 && (
                  <div
                    className="absolute top-0 h-full rounded-full bg-status-red"
                    style={{ width: `${errorWidth}%`, opacity: 0.8 }}
                  />
                )}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
