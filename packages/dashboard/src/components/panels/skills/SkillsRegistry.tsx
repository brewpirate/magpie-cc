import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSkills } from '@/hooks/useQueries'
import type { Skill } from '@/lib/api'
import { api } from '@/lib/api'

const AUTONOMY_LEVELS = ['auto', 'review', 'manual'] as const
type Autonomy = Skill['autonomy_level']

function SkillRow({
  skill,
  onAutonomyChange,
}: {
  skill: Skill
  onAutonomyChange: () => void
}) {
  const [saving, setSaving] = useState(false)

  async function patch(level: Autonomy) {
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
        <p className="truncate font-mono text-sm text-text">{skill.name}</p>
        {skill.description && (
          <p className="mt-0.5 line-clamp-2 text-text-subtle text-xs">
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
              : 'text-text-subtle hover:text-text-dim'
          return (
            <button
              type="button"
              key={level}
              onClick={() => patch(level)}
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
export function SkillsRegistry() {
  const queryClient = useQueryClient()
  const { data, isLoading } = useSkills()
  const skills = data?.skills ?? []

  if (isLoading) return <SkeletonCard />

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Skills Registry</CardTitle>
          <button
            type="button"
            onClick={() => {
              api
                .syncSkills()
                .then(() =>
                  queryClient.invalidateQueries({ queryKey: ['skills'] }),
                )
                .catch(() => {})
            }}
            className="font-mono text-text-subtle text-xs transition-colors hover:text-text-dim"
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
          {skills.map((s) => (
            <SkillRow
              key={s.name}
              skill={s}
              onAutonomyChange={() =>
                queryClient.invalidateQueries({ queryKey: ['skills'] })
              }
            />
          ))}
        </div>
      )}
    </Card>
  )
}
