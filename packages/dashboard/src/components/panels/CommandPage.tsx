import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import { useDecisions, useInbox } from '@/hooks/useQueries'
import { AccountSwitcherCard } from './AccountSwitcherCard'
import { AttentionBar } from './AttentionBar'
import { KpiRow } from './KpiRow'
import { LiveSessionsCard } from './LiveSessionsCard'
import {
  DecisionLatencyCard,
  DecisionsCard,
  EmergencyStopBanner,
  InboxCard,
  SchedulesCard,
  TaskBoard,
} from './MissionControlPanels'
import {
  AgentFanoutCard,
  CacheEfficiencyCard,
  CostByOutcomeCard,
  EditAcceptanceCard,
  HookActivityCard,
  PressurePanel,
  ProductivityCard,
  ProjectBreakdownCard,
  SessionOutcomesCard,
  ToolLatencyCard,
} from './ObservabilityPanels'
import { SystemHealthStrip } from './SystemHealthStrip'
import { TokensTimeline } from './tokens/TokensTimeline'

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

export function CommandPage() {
  return (
    <div className="space-y-6">
      <SystemHealthStrip />
      <AttentionBar />
      <KpiRow />

      <CollapsibleSection id="account-switcher" title="Account">
        <AccountSwitcherCard />
      </CollapsibleSection>

      <CollapsibleSection id="live-sessions" title="Live Sessions">
        <LiveSessionsCard />
      </CollapsibleSection>

      <MissionControlSection />

      <CollapsibleSection id="token-usage" title="Token Usage">
        <TokensTimeline query={{ range: '7d' }} />
      </CollapsibleSection>

      <CollapsibleSection id="observability" title="Observability">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CacheEfficiencyCard />
          <SessionOutcomesCard />
          <CostByOutcomeCard />
          <ToolLatencyCard />
          <HookActivityCard />
          <ProjectBreakdownCard />
          <AgentFanoutCard />
          <EditAcceptanceCard />
          <ProductivityCard />
        </div>
      </CollapsibleSection>

      <CollapsibleSection id="pressure" title="System Pressure">
        <PressurePanel />
      </CollapsibleSection>
    </div>
  )
}
