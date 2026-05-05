import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ApiErrorTaxonomyCard } from '@/components/panels/activity/ApiErrorTaxonomyCard'
import { ChartsStrip } from '@/components/panels/activity/ChartsStrip'
import { EventDistributionCard } from '@/components/panels/activity/EventDistributionCard'
import { HeatmapGrid } from '@/components/panels/activity/HeatmapGrid'
import { OtelFirehose } from '@/components/panels/activity/OtelFirehose'
import { SessionsTable } from '@/components/panels/activity/SessionsTable'
import { ToolSequenceCard } from '@/components/panels/activity/ToolSequenceCard'
import { ToolSizeLatencyCard } from '@/components/panels/activity/ToolSizeLatencyCard'
import { UnifiedFailures } from '@/components/panels/activity/UnifiedFailures'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'

type Range = 'today' | '24h' | '7d' | '30d'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

export const Route = createFileRoute('/activity')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as const),
  }),
  component: ActivityPage,
})

function ActivityPage() {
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

      <CollapsibleSection id="activity-otel-insights" title="OTEL Insights">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <EventDistributionCard range={range} />
          <ApiErrorTaxonomyCard range={range} />
        </div>
        <div className="mt-4">
          <ToolSizeLatencyCard range={range} />
        </div>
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
