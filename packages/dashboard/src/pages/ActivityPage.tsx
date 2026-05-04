import { useNavigate } from '@tanstack/react-router'
import { Route } from '@/routes/activity'
import {
  ChartsStrip,
  HeatmapGrid,
  OtelFirehose,
  SessionsTable,
  UnifiedFailures,
} from '@/components/panels/ActivityPanels'
import { ToolSequenceCard } from '@/components/panels/ObservabilityPanels'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'

export function ActivityPage() {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/activity' })

  return (
    <div className="space-y-6">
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

      <CollapsibleSection id="activity-heatmap" title="Token Heatmap">
        <HeatmapGrid />
      </CollapsibleSection>

      <CollapsibleSection id="activity-charts" title="Session Trends">
        <ChartsStrip range={range} />
      </CollapsibleSection>

      <CollapsibleSection id="activity-sequences" title="Tool Sequences">
        <ToolSequenceCard range={range} />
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
