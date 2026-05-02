import { AttentionBar } from "./AttentionBar";
import { KpiRow } from "./KpiRow";
import { SystemHealthStrip } from "./SystemHealthStrip";
import { TokenUsageCard } from "./TokenUsageCard";
import { LiveSessionsCard } from "./LiveSessionsCard";
import {
  CacheEfficiencyCard, SessionOutcomesCard, ToolLatencyCard,
  HookActivityCard, ProjectBreakdownCard, AgentFanoutCard,
  EditAcceptanceCard, ProductivityCard, PressurePanel,
  CostByOutcomeCard,
} from "./ObservabilityPanels";
import {
  EmergencyStopBanner, TaskBoard, SchedulesCard,
  DecisionsCard, InboxCard, DecisionLatencyCard,
} from "./MissionControlPanels";
import { AccountSwitcherCard } from "./AccountSwitcherCard";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { useDecisions, useInbox } from "@/hooks/useQueries";

function MissionControlSection() {
  const { data: decisionsData } = useDecisions("pending");
  const { data: inboxData } = useInbox(true);
  const pendingDecisions = decisionsData?.decisions?.length ?? 0;
  const unreadInbox = inboxData?.unread_count ?? 0;

  return (
    <CollapsibleSection id="mission-control" title="Mission Control">
      <EmergencyStopBanner />
      <div className="space-y-4">
        <TaskBoard />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <SchedulesCard />
          <div className="space-y-4">
            <DecisionsCard />
            <InboxCard />
          </div>
          <DecisionLatencyCard />
        </div>
      </div>
    </CollapsibleSection>
  );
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
        <TokenUsageCard />
      </CollapsibleSection>

      <CollapsibleSection id="observability" title="Observability">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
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
  );
}
