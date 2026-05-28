import type React from 'react'
import { useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSkills } from '@/hooks/useQueries'
import type { Skill } from '@/lib/api'
import { api } from '@/lib/api'

/**
 * The three autonomy levels a skill can be set to, ordered least-to-most
 * permissive. Drives the toggle buttons rendered for each skill row.
 */
const AUTONOMY_LEVELS = ['ask', 'auto', 'deny'] as const
/**
 * Union of the valid autonomy levels, derived from {@link AUTONOMY_LEVELS} so
 * the type and the rendered buttons can never drift apart.
 */
type Autonomy = (typeof AUTONOMY_LEVELS)[number]

/**
 * One row in the skills registry: shows the skill name + description and the
 * three autonomy toggle buttons. Owns the per-row `saving` state so a click
 * persists the new level via the API and disables the buttons until the
 * request settles, then asks the parent to refetch via `onAutonomyChange`.
 */
function SkillRow({
  skill,
  onAutonomyChange,
}: {
  skill: Skill
  onAutonomyChange: () => void
}): React.ReactElement {
  const [saving, setSaving] = useState(false)

  async function patch(level: Autonomy): Promise<void> {
    if (saving) return
    setSaving(true)
    try {
      await api.updateSkillAutonomy(skill.name, level)
      onAutonomyChange()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex items-start gap-3 border-border/40 border-b py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-foreground text-sm">
          {skill.name}
        </p>
        {skill.description && (
          <p className="mt-0.5 line-clamp-2 text-muted-foreground text-xs">
            {skill.description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-1">
        {AUTONOMY_LEVELS.map((level) => {
          const activeColorMap: Record<string, string> = {
            deny: 'bg-status-red/20 text-status-red',
            auto: 'bg-status-cyan/20 text-status-cyan',
            ask: 'bg-status-amber/20 text-status-amber',
          }
          const activeClass =
            skill.autonomy_level === level
              ? (activeColorMap[level] ?? '')
              : 'text-muted-foreground hover:text-muted-foreground'
          return (
            <button
              type="button"
              key={level}
              onClick={(): void => {
                void patch(level)
              }}
              disabled={saving}
              className={`rounded px-2 py-0.5 font-mono text-xs transition-colors ${activeClass}`}
            >
              {level}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Lists all registered skills with inline autonomy-level controls (ask/auto/deny).
 * Includes a sync button to reload skills from disk.
 */
export function SkillsRegistry(): React.ReactElement {
  const { data, isLoading, refetch } = useSkills()
  const skills = data?.skills ?? []

  if (isLoading) return <SkeletonCard />

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Skills Registry</CardTitle>
          <button
            type="button"
            onClick={(): void => {
              api
                .syncSkills()
                .then(() => refetch())
                .catch(() => {})
            }}
            className="font-mono text-muted-foreground text-xs transition-colors hover:text-muted-foreground"
          >
            sync
          </button>
        </div>
      </CardHeader>
      {skills.length === 0 ? (
        <EmptyState
          message="No skills found"
          detail="Skills are loaded from ~/.claude/ plugin directories."
        />
      ) : (
        <div>
          {skills.map((skill) => (
            <SkillRow
              key={skill.name}
              skill={skill}
              onAutonomyChange={() => refetch()}
            />
          ))}
        </div>
      )}
    </Card>
  )
}
