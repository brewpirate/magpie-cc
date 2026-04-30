import { AttentionBar } from "./AttentionBar";
import { KpiRow } from "./KpiRow";
import { SystemHealthStrip } from "./SystemHealthStrip";
import { TokenUsageCard } from "./TokenUsageCard";
import { LiveSessionsCard } from "./LiveSessionsCard";
import {
  CacheEfficiencyCard, SessionOutcomesCard, ToolLatencyCard,
  HookActivityCard, ProjectBreakdownCard, AgentFanoutCard,
  EditAcceptanceCard, ProductivityCard, PressurePanel,
} from "./ObservabilityPanels";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";

export function CommandPage() {
  return (
    <div className="space-y-6">
      <SystemHealthStrip />
      <AttentionBar />
      <KpiRow />

      <CollapsibleSection id="live-sessions" title="Live Sessions">
        <LiveSessionsCard />
      </CollapsibleSection>

      <CollapsibleSection id="token-usage" title="Token Usage">
        <TokenUsageCard />
      </CollapsibleSection>

      <CollapsibleSection id="observability" title="Observability">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <CacheEfficiencyCard />
          <SessionOutcomesCard />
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

      <CollapsibleSection id="mission-control" title="Mission Control" defaultOpen={false}>
        <div className="py-6 text-center text-sm text-text-subtle">
          Task board, schedules, decisions, and inbox are coming in Phase 2.
        </div>
      </CollapsibleSection>
    </div>
  );
}
