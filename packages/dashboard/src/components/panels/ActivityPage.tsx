import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import {
  ChartsStrip,
  HeatmapGrid,
  OtelFirehose,
  SessionsTable,
  UnifiedFailures,
} from './ActivityPanels'
import { ToolSequenceCard } from './ObservabilityPanels'

export function ActivityPage() {
  return (
    <div className="space-y-6">
      <CollapsibleSection id="activity-heatmap" title="Token Heatmap">
        <HeatmapGrid />
      </CollapsibleSection>

      <CollapsibleSection id="activity-charts" title="Session Trends">
        <ChartsStrip />
      </CollapsibleSection>

      <CollapsibleSection id="activity-sequences" title="Tool Sequences">
        <ToolSequenceCard />
      </CollapsibleSection>

      <CollapsibleSection id="activity-otel" title="OTEL Firehose">
        <OtelFirehose />
      </CollapsibleSection>

      <CollapsibleSection id="activity-failures" title="Error Sessions">
        <UnifiedFailures />
      </CollapsibleSection>

      <CollapsibleSection
        id="activity-sessions"
        title="Session History"
        defaultOpen={false}
      >
        <SessionsTable />
      </CollapsibleSection>
    </div>
  )
}
