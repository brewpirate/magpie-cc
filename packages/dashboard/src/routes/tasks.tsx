import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { MagpieCardGrid } from '@/components/magpie/MagpieCardGrid'
import { DecisionLatencyCard } from '@/components/panels/command/DecisionLatencyCard'
import { DecisionsCard } from '@/components/panels/command/DecisionsCard'
import { EmergencyStopBanner } from '@/components/panels/command/EmergencyStopBanner'
import { InboxCard } from '@/components/panels/command/InboxCard'
import { SchedulesCard } from '@/components/panels/command/SchedulesCard'
import { TaskBoard } from '@/components/panels/command/TaskBoard'
import { useManifestState } from '@/hooks/useManifestState'

export const Route = createFileRoute('/tasks')({
  component: TasksPage,
})

/**
 * Empty default manifest shared by every Magpie section on `/tasks`.
 * Each migrated panel declares its own `defaultColSpan` so the grid
 * renders them in JSX order with declared spans until the user
 * mutates something via the chrome controls.
 */
const TASKS_EMPTY_DEFAULT_MANIFEST = [] as const

/**
 * Renders the /tasks screen: the operator command board for orchestrated
 * agent work — the emergency-stop banner, the task board, schedules, recent
 * decisions, the inbox, and decision-latency metrics.
 */
function TasksPage(): React.ReactElement {
  // Per-section manifest state. Each section gets its own
  // localStorage key (`tasks-<slug>`) so a user's per-section layout
  // doesn't bleed across sections.
  const [boardManifest, setBoardManifest] = useManifestState({
    storageKey: 'tasks-board',
    defaultManifest: TASKS_EMPTY_DEFAULT_MANIFEST,
  })
  const [opsManifest, setOpsManifest] = useManifestState({
    storageKey: 'tasks-ops',
    defaultManifest: TASKS_EMPTY_DEFAULT_MANIFEST,
  })

  return (
    <div className="space-y-4">
      <EmergencyStopBanner />
      <MagpieCardGrid
        manifest={boardManifest}
        onManifestChange={setBoardManifest}
      >
        <TaskBoard id="tasks-task-board" />
      </MagpieCardGrid>
      <MagpieCardGrid manifest={opsManifest} onManifestChange={setOpsManifest}>
        <SchedulesCard id="tasks-schedules" />
        <DecisionsCard id="tasks-decisions" />
        <InboxCard id="tasks-inbox" />
        <DecisionLatencyCard id="tasks-decision-latency" />
      </MagpieCardGrid>
    </div>
  )
}
