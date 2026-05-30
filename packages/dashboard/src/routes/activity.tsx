import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { StandardRange } from '@/lib/schemas'
import type React from 'react'
import { useEffect } from 'react'
import { AccountFilterSelect } from '@/components/layout/AccountFilterSelect'
import { MagpieCardGrid } from '@/components/magpie/MagpieCardGrid'
import { ChartsStrip } from '@/components/panels/activity/ChartsStrip'
import { HeatmapGrid } from '@/components/panels/activity/HeatmapGrid'
import { OtelFirehose } from '@/components/panels/activity/OtelFirehose'
import { SessionsTable } from '@/components/panels/activity/SessionsTable'
import { ToolSequenceCard } from '@/components/panels/activity/ToolSequenceCard'
import { UnifiedFailures } from '@/components/panels/activity/UnifiedFailures'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useManifestState } from '@/hooks/useManifestState'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'

/** Local alias for the shared range-preset vocabulary used by the window control bar. */
type Range = StandardRange
/** The three activity views the page switches between. */
type Tab = 'session' | 'tools' | 'otel'

/** Range presets accepted in the URL; anything else falls back to the persisted or 7d default. */
const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']
/** Tab identifiers accepted in the URL; an unknown value falls back to the Session tab. */
const VALID_TABS: Tab[] = ['session', 'tools', 'otel']

/** Shape of `/activity`'s URL search params. `account` (issue #306,
 *  Phase 4) is optional so external `<Link to="/activity">` callers don't
 *  have to know about the facet — absence means "all accounts". */
interface ActivitySearch {
  range: Range
  tab: Tab
  account?: string
}

export const Route = createFileRoute('/activity')({
  validateSearch: (search: Record<string, unknown>): ActivitySearch => {
    const normalizedSearch: ActivitySearch = {
      range: VALID_RANGES.includes(search.range as Range)
        ? (search.range as Range)
        : (getPersistedRange(VALID_RANGES) ?? ('7d' as const)),
      tab: VALID_TABS.includes(search.tab as Tab)
        ? (search.tab as Tab)
        : ('session' as const),
    }
    if (typeof search.account === 'string' && search.account.length > 0) {
      normalizedSearch.account = search.account
    }
    return normalizedSearch
  },
  component: ActivityPage,
})

/**
 * Empty default manifest shared by every Magpie section on `/activity`.
 * Each migrated panel declares its own `defaultColSpan` so the grid
 * renders them in JSX order with declared spans until the user
 * mutates something via the chrome controls. Mirrors the `/tokens`
 * route's `TOKENS_EMPTY_DEFAULT_MANIFEST` constant.
 */
const ACTIVITY_EMPTY_DEFAULT_MANIFEST = [] as const

/**
 * Renders the /activity screen: a tabbed view of recent agent activity over a
 * tunable window — the Session tab (heatmap, charts, failures, sessions table),
 * the Tools tab (tool-sequence analysis), and the Otel tab (raw OTEL firehose).
 * The active range is mirrored into shared persistence so sibling pages stay in
 * sync.
 */
function ActivityPage(): React.ReactElement {
  const { range, tab, account } = Route.useSearch()
  const navigate = useNavigate({ from: '/activity' })

  // Per-tab manifest state for the Magpie-migrated grids. Each tab
  // gets its own localStorage key so a user's per-tab layout doesn't
  // bleed across tabs (the Session tab has four cards, the others
  // one each).
  const [sessionManifest, setSessionManifest] = useManifestState({
    storageKey: 'activity-session',
    defaultManifest: ACTIVITY_EMPTY_DEFAULT_MANIFEST,
  })
  const [toolsManifest, setToolsManifest] = useManifestState({
    storageKey: 'activity-tools',
    defaultManifest: ACTIVITY_EMPTY_DEFAULT_MANIFEST,
  })
  const [otelManifest, setOtelManifest] = useManifestState({
    storageKey: 'activity-otel',
    defaultManifest: ACTIVITY_EMPTY_DEFAULT_MANIFEST,
  })

  useEffect(() => {
    setPersistedRange(range)
  }, [range])

  const setRange = (
    next: { range: Range } | { from: string; to: string },
  ): void => {
    if ('range' in next) {
      navigate({
        search: (prev: ActivitySearch) => ({
          ...prev,
          range: next.range,
        }),
      }).catch(() => {})
    }
  }

  const setTab = (next: string): void => {
    navigate({
      search: (prev: ActivitySearch) => ({
        ...prev,
        tab: next as Tab,
      }),
    }).catch(() => {})
  }

  // Account-facet setter mirroring the /sessions + /tokens convention —
  // `undefined` drops the param so the URL stays clean for the
  // all-accounts default. Issue #306, Phase 4.
  const setAccount = (nextAccount: string | undefined): void => {
    navigate({
      search: (prev: ActivitySearch) => {
        const { account: _drop, ...rest } = prev
        return nextAccount ? { ...rest, account: nextAccount } : rest
      },
    }).catch(() => {})
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <WindowControlBar
          value={{ range }}
          onChange={setRange}
          showCwd={false}
          showCustom={false}
        />
        <AccountFilterSelect value={account} onChange={setAccount} />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="session">Session</TabsTrigger>
          <TabsTrigger value="tools">Tools</TabsTrigger>
          <TabsTrigger value="otel">Otel</TabsTrigger>
        </TabsList>

        <TabsContent value="session" className="space-y-4">
          <MagpieCardGrid
            manifest={sessionManifest}
            onManifestChange={setSessionManifest}
          >
            <HeatmapGrid id="activity-heatmap" />
            <ChartsStrip id="activity-charts-strip" range={range} />
            <UnifiedFailures id="activity-failures" accountId={account} />
            <SessionsTable id="activity-sessions-table" accountId={account} />
          </MagpieCardGrid>
        </TabsContent>

        <TabsContent value="tools" className="space-y-4">
          <MagpieCardGrid
            manifest={toolsManifest}
            onManifestChange={setToolsManifest}
          >
            <ToolSequenceCard id="activity-tool-sequence" range={range} />
          </MagpieCardGrid>
        </TabsContent>

        <TabsContent value="otel" className="space-y-4">
          <MagpieCardGrid
            manifest={otelManifest}
            onManifestChange={setOtelManifest}
          >
            <OtelFirehose id="activity-otel-firehose" />
          </MagpieCardGrid>
        </TabsContent>
      </Tabs>
    </div>
  )
}
