import type React from 'react'
import { useState } from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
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
 * Lists all registered skills with inline autonomy-level controls
 * (ask/auto/deny) and a `sync` button to reload skills from disk.
 * Lifecycle stays inline because the `sync` button needs the same
 * `refetch` function the rows use for optimistic invalidation — the
 * MagpieQueryCard wrapper can't expose `refetch` to the actions slot.
 * Chrome (title + sync button) sits in {@link MagpieCard}.
 */
export function SkillsRegistry(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const { data, isLoading, isError, error, refetch } = useSkills()
  const skills = data?.skills ?? []

  const syncActions = (
    <button
      type="button"
      onClick={(): void => {
        api
          .syncSkills()
          .then(() => refetch())
          .catch(() => {})
      }}
      className="font-mono text-muted-foreground text-xs transition-colors hover:text-foreground"
    >
      sync
    </button>
  )

  return (
    <MagpieCard
      id={id}
      title="Skills Registry"
      actions={syncActions}
      defaultColSpan={12}
      {...gridProps}
    >
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState error={error} label="skills registry" />}
      {!(isLoading || isError) && skills.length === 0 && (
        <EmptyState
          message="No skills found"
          detail="Skills are loaded from ~/.claude/ plugin directories."
        />
      )}
      {!(isLoading || isError) && skills.length > 0 && (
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
    </MagpieCard>
  )
}
