import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { StandardRange } from '@/lib/schemas'
import type React from 'react'
import { useEffect } from 'react'
import { ChartsStrip } from '@/components/panels/activity/ChartsStrip'
import { HeatmapGrid } from '@/components/panels/activity/HeatmapGrid'
import { OtelFirehose } from '@/components/panels/activity/OtelFirehose'
import { SessionsTable } from '@/components/panels/activity/SessionsTable'
import { ToolSequenceCard } from '@/components/panels/activity/ToolSequenceCard'
import { UnifiedFailures } from '@/components/panels/activity/UnifiedFailures'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'

type Range = StandardRange
type Tab = 'session' | 'tools' | 'otel'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']
const VALID_TABS: Tab[] = ['session', 'tools', 'otel']

export const Route = createFileRoute('/activity')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : (getPersistedRange(VALID_RANGES) ?? ('7d' as const)),
    tab: VALID_TABS.includes(search.tab as Tab)
      ? (search.tab as Tab)
      : ('session' as const),
  }),
  component: ActivityPage,
})

function ActivityPage(): React.ReactElement {
  const { range, tab } = Route.useSearch()
  const navigate = useNavigate({ from: '/activity' })

  useEffect(() => {
    setPersistedRange(range)
  }, [range])

  const setRange = (
    next: { range: Range } | { from: string; to: string },
  ): void => {
    if ('range' in next) {
      navigate({
        search: (prev: { range: Range; tab: Tab }) => ({
          ...prev,
          range: next.range,
        }),
      }).catch(() => {})
    }
  }

  const setTab = (next: string): void => {
    navigate({
      search: (prev: { range: Range; tab: Tab }) => ({
        ...prev,
        tab: next as Tab,
      }),
    }).catch(() => {})
  }

  return (
    <div className="space-y-4">
      <WindowControlBar
        value={{ range }}
        onChange={setRange}
        showCwd={false}
        showCustom={false}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="session">Session</TabsTrigger>
          <TabsTrigger value="tools">Tools</TabsTrigger>
          <TabsTrigger value="otel">Otel</TabsTrigger>
        </TabsList>

        <TabsContent value="session" className="space-y-4">
          <HeatmapGrid />
          <ChartsStrip range={range} />
          <UnifiedFailures />
          <SessionsTable />
        </TabsContent>

        <TabsContent value="tools" className="space-y-4">
          <ToolSequenceCard range={range} />
        </TabsContent>

        <TabsContent value="otel" className="space-y-4">
          <OtelFirehose />
        </TabsContent>
      </Tabs>
    </div>
  )
}
