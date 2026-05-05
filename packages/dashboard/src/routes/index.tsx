import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AccountSwitcherCard } from '@/components/panels/command/AccountSwitcherCard'
import { AttentionBar } from '@/components/panels/command/AttentionBar'
import { EmergencyStopBanner } from '@/components/panels/command/EmergencyStopBanner'
import { KpiRow } from '@/components/panels/command/KpiRow'
import { LiveSessionsCard } from '@/components/panels/command/LiveSessionsCard'
import { SystemHealthStrip } from '@/components/panels/command/SystemHealthStrip'
import { AgentFanoutCard } from '@/components/panels/command/AgentFanoutCard'
import { CacheEfficiencyCard } from '@/components/panels/command/CacheEfficiencyCard'
import { CostByOutcomeCard } from '@/components/panels/command/CostByOutcomeCard'
import { DecisionLatencyCard } from '@/components/panels/command/DecisionLatencyCard'
import { DecisionsCard } from '@/components/panels/command/DecisionsCard'
import { EditAcceptanceCard } from '@/components/panels/command/EditAcceptanceCard'
import { DecisionVolumeCard } from '@/components/panels/command/DecisionVolumeCard'
import { SystemHealthRadarCard } from '@/components/panels/command/SystemHealthRadarCard'
import { HookActivityCard } from '@/components/panels/command/HookActivityCard'
import { InboxCard } from '@/components/panels/command/InboxCard'
import { PressurePanel } from '@/components/panels/command/PressurePanel'
import { ProductivityCard } from '@/components/panels/command/ProductivityCard'
import { ProjectBreakdownCard } from '@/components/panels/command/ProjectBreakdownCard'
import { SchedulesCard } from '@/components/panels/command/SchedulesCard'
import { SessionOutcomesCard } from '@/components/panels/command/SessionOutcomesCard'
import { TaskBoard } from '@/components/panels/command/TaskBoard'
import { ToolLatencyCard } from '@/components/panels/command/ToolLatencyCard'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import { useDecisions, useInbox } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as const),
  }),
  component: CommandPage,
})

function MissionControlSection() {
  const { data: decisionsData } = useDecisions('pending')
  const { data: inboxData } = useInbox(true)
  const _pendingDecisions = decisionsData?.decisions?.length ?? 0
  const _unreadInbox = inboxData?.unread_count ?? 0

  return (
    <CollapsibleSection id="mission-control" title="Mission Control">
      <EmergencyStopBanner />
      <div className="space-y-4">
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
    </CollapsibleSection>
  )
}

function CommandPage() {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })

  return (
    <div className="space-y-6">
      <SystemHealthStrip />
      <AttentionBar />
      <KpiRow />

      <WindowControlBar
        value={{ range }}
        onChange={(next) => {
          if ('range' in next) {
            navigate({ search: { range: next.range } }).catch(() => {})
          }
        }}
        showCwd={false}
        showCustom={false}
      />

      <CollapsibleSection id="account-switcher" title="Account">
        <AccountSwitcherCard />
      </CollapsibleSection>

      <CollapsibleSection id="live-sessions" title="Live Sessions">
        <LiveSessionsCard />
      </CollapsibleSection>

      <MissionControlSection />

      <CollapsibleSection id="token-usage" title="Token Usage">
        <TokensTimeline query={{ range }} />
      </CollapsibleSection>

      <CollapsibleSection id="observability" title="Observability">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SystemHealthRadarCard range={range} />
          <CacheEfficiencyCard range={range} />
          <SessionOutcomesCard range={range} />
          <CostByOutcomeCard range={range} />
          <ToolLatencyCard range={range} />
          <HookActivityCard range={range} />
          <ProjectBreakdownCard range={range} />
          <AgentFanoutCard range={range} />
          <EditAcceptanceCard range={range} />
          <ProductivityCard range={range} />
          <DecisionVolumeCard range={range} />
        </div>
      </CollapsibleSection>

      <CollapsibleSection id="pressure" title="System Pressure">
        <PressurePanel range={range} />
      </CollapsibleSection>
    </div>
  )
}
