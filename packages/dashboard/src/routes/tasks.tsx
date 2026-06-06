import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { EmergencyStopBanner } from '@/components/panels/command/EmergencyStopBanner'
import { useManifestState } from '@/hooks/useManifestState'

export const Route = createFileRoute('/tasks')({
  component: TasksPage,
})

/**
 * Default board-section layout: the task board (#338 — one of the final route
 * conversions). The section is a {@link RegistryCardGrid} that looks its ids
 * up in `CARD_REGISTRY`; spans come from each card's own MagpieCard
 * declaration. Seeded so a first-time visitor sees the full page;
 * {@link useManifestState} persists resize / hide / reorder edits per section.
 */
const TASKS_BOARD_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'tasks-task-board' },
]
/** Ops section: schedules, recent decisions, the inbox, and decision-latency. */
const TASKS_OPS_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'tasks-schedules' },
  { id: 'tasks-decisions' },
  { id: 'tasks-inbox' },
  { id: 'tasks-decision-latency' },
]

/**
 * Renders the /tasks screen: the operator command board for orchestrated
 * agent work — the emergency-stop banner, the task board, schedules, recent
 * decisions, the inbox, and decision-latency metrics. Every panel is now a
 * registry/library card with the full grid chrome (resize, hide, collapse,
 * drag-to-reorder in edit mode), reached via a single page-level "Edit
 * layout" toggle (#338). The emergency-stop banner stays inline (it's not a
 * card). No `PageProvider`: these cards take no page-level inputs.
 */
function TasksPage(): React.ReactElement {
  // Layout-edit mode pins every card's chrome across both section grids.
  const [isEditMode, setIsEditMode] = useState(false)

  // Per-section manifest state. Each section gets its own localStorage key
  // (`tasks-<slug>`) so a user's per-section layout doesn't bleed across.
  const [boardManifest, setBoardManifest] = useManifestState({
    storageKey: 'tasks-board',
    defaultManifest: TASKS_BOARD_DEFAULT_MANIFEST,
  })
  const [opsManifest, setOpsManifest] = useManifestState({
    storageKey: 'tasks-ops',
    defaultManifest: TASKS_OPS_DEFAULT_MANIFEST,
  })

  return (
    <div className="space-y-4">
      <EmergencyStopBanner />
      <div className="flex justify-end">
        <button
          type="button"
          onClick={(): void => setIsEditMode((previous) => !previous)}
          aria-pressed={isEditMode}
          className="shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
        >
          {isEditMode ? 'Done' : 'Edit layout'}
        </button>
      </div>
      <RegistryCardGrid
        manifest={boardManifest}
        onManifestChange={setBoardManifest}
        isEditMode={isEditMode}
      />
      <RegistryCardGrid
        manifest={opsManifest}
        onManifestChange={setOpsManifest}
        isEditMode={isEditMode}
      />
    </div>
  )
}
