import { useNavigate } from '@tanstack/react-router'
import { Route } from '@/routes/index'
import { AccountSwitcherCard } from '@/components/panels/AccountSwitcherCard'
import { AttentionBar } from '@/components/panels/AttentionBar'
import { KpiRow } from '@/components/panels/KpiRow'
import { LiveSessionsCard } from '@/components/panels/LiveSessionsCard'
import {
  DecisionLatencyCard,
  DecisionsCard,
  EmergencyStopBanner,
  InboxCard,
  SchedulesCard,
  TaskBoard,
} from '@/components/panels/MissionControlPanels'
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
} from '@/components/panels/ObservabilityPanels'
import { SystemHealthStrip } from '@/components/panels/SystemHealthStrip'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import { useDecisions, useInbox } from '@/hooks/useQueries'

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
          <CacheEfficiencyCard range={range} />
          <SessionOutcomesCard range={range} />
          <CostByOutcomeCard range={range} />
          <ToolLatencyCard range={range} />
          <HookActivityCard range={range} />
          <ProjectBreakdownCard range={range} />
          <AgentFanoutCard range={range} />
          <EditAcceptanceCard range={range} />
          <ProductivityCard range={range} />
        </div>
      </CollapsibleSection>

      <CollapsibleSection id="pressure" title="System Pressure">
        <PressurePanel range={range} />
      </CollapsibleSection>
    </div>
  )
}
