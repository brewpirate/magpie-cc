import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { DecisionLatencyCard } from '@/components/panels/command/DecisionLatencyCard'
import { DecisionsCard } from '@/components/panels/command/DecisionsCard'
import { EmergencyStopBanner } from '@/components/panels/command/EmergencyStopBanner'
import { InboxCard } from '@/components/panels/command/InboxCard'
import { SchedulesCard } from '@/components/panels/command/SchedulesCard'
import { TaskBoard } from '@/components/panels/command/TaskBoard'

export const Route = createFileRoute('/tasks')({
  component: TasksPage,
})

/**
 * Renders the /tasks screen: the operator command board for orchestrated
 * agent work — the emergency-stop banner, the task board, schedules, recent
 * decisions, the inbox, and decision-latency metrics.
 */
function TasksPage(): React.ReactElement {
  return (
    <div className="space-y-4">
      <EmergencyStopBanner />
      <TaskBoard />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SchedulesCard />
        <div className="space-y-4">
          <DecisionsCard />
          <InboxCard />
        </div>
        <DecisionLatencyCard />
      </div>
    </div>
  )
}
