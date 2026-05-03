import { useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSkills } from '@/hooks/useQueries'
import type { Skill } from '@/lib/api'
import { api } from '@/lib/api'

const AUTONOMY_LEVELS = ['ask', 'auto', 'deny'] as const
type Autonomy = (typeof AUTONOMY_LEVELS)[number]

function _autonomyColor(level: string): 'amber' | 'cyan' | 'red' | 'default' {
  if (level === 'auto') return 'cyan'
  if (level === 'deny') return 'red'
  if (level === 'ask') return 'amber'
  return 'default'
}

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

export function SkillsRegistry() {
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
            onClick={() => {
              api
                .syncSkills()
                .then(() => refetch())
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
              onAutonomyChange={() => refetch()}
            />
          ))}
        </div>
      )}
    </Card>
  )
}

export function SkillCostCard() {
  const { data, isLoading } = useSkills()
  if (isLoading) return <SkeletonCard />
  const skills = data?.skills ?? []
  const byAutonomy = skills.reduce((acc: Record<string, number>, s) => {
    acc[s.autonomy_level] = (acc[s.autonomy_level] ?? 0) + 1
    return acc
  }, {})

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
              auto: 'text-accent',
              ask: 'text-status-amber',
            }
            const levelColor = levelColorMap[level] ?? 'text-text'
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
            <span className="font-bold font-mono text-2xl text-text">
              {skills.length}
            </span>
          </div>
        </div>
      )}
    </Card>
  )
}

export function ContextHealthCard() {
  const { data, isLoading } = useSkills()
  if (isLoading) return <SkeletonCard />
  const skills = data?.skills ?? []
  const withDesc = skills.filter((s) => s.description).length
  const withTrigger = skills.filter((s) => s.user_invocable).length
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
              <span className="text-text-subtle">Description coverage</span>
              <span className="font-mono text-text">
                {withDesc}/{skills.length}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all ${pctBarColor}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-text-subtle">Trigger phrases</span>
            <span className="font-mono text-text">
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
