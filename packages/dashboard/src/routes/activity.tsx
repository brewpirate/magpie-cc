import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { StandardRange } from '@/lib/schemas'
import type React from 'react'
import { useEffect, useState } from 'react'
import { AccountFilterSelect } from '@/components/layout/AccountFilterSelect'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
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
 * Default per-tab layouts for the `/activity` grids (#338 — one of the final
 * route conversions). Each tab is a {@link RegistryCardGrid} that looks its
 * ids up in `CARD_REGISTRY`; the manifest carries the ids in order and each
 * card's span comes from its own MagpieCard declaration. Seeded (not empty)
 * so a first-time visitor sees the full page; {@link useManifestState}
 * persists the user's resize / hide / reorder edits over the top, per tab.
 */
const ACTIVITY_SESSION_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'activity-heatmap' },
  { id: 'activity-charts-strip' },
  { id: 'activity-failures' },
  { id: 'activity-sessions-table' },
]
/** Tools tab: the tool-sequence analysis card. */
const ACTIVITY_TOOLS_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'activity-tool-sequence' },
]
/** Otel tab: the raw OTEL firehose. */
const ACTIVITY_OTEL_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'activity-otel-firehose' },
]

/**
 * Renders the /activity screen: a tabbed view of recent agent activity over a
 * tunable window — the Session tab (heatmap, charts, failures, sessions table),
 * the Tools tab (tool-sequence analysis), and the Otel tab (raw OTEL firehose).
 * Every panel is now a registry/library card with the full grid chrome
 * (resize, hide, collapse, drag-to-reorder in edit mode), reached via a single
 * page-level "Edit layout" toggle (#338).
 *
 * The route stays the authority for the page's shared inputs (range + account,
 * owned via URL search params) and publishes them into {@link PageProvider}
 * context so the cards read them via `usePageContext()` instead of bespoke
 * props. The active range is mirrored into shared persistence so sibling pages
 * stay in sync.
 */
function ActivityPage(): React.ReactElement {
  const { range, tab, account } = Route.useSearch()
  const navigate = useNavigate({ from: '/activity' })

  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible across all three tab grids.
  const [isEditMode, setIsEditMode] = useState(false)

  // Per-tab manifest state for the registry-driven grids. Each tab gets its
  // own localStorage key so a user's per-tab layout doesn't bleed across tabs
  // (the Session tab has four cards, the others one each).
  const [sessionManifest, setSessionManifest] = useManifestState({
    storageKey: 'activity-session',
    defaultManifest: ACTIVITY_SESSION_DEFAULT_MANIFEST,
  })
  const [toolsManifest, setToolsManifest] = useManifestState({
    storageKey: 'activity-tools',
    defaultManifest: ACTIVITY_TOOLS_DEFAULT_MANIFEST,
  })
  const [otelManifest, setOtelManifest] = useManifestState({
    storageKey: 'activity-otel',
    defaultManifest: ACTIVITY_OTEL_DEFAULT_MANIFEST,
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
    // PageProvider publishes the activity page's range + account into context
    // so the registry-driven cards read them via usePageContext() instead of
    // props (#338). The route stays the authority (URL search + control bar).
    <PageProvider range={range} account={account}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <WindowControlBar
            value={{ range }}
            onChange={setRange}
            showCwd={false}
            showCustom={false}
          />
          <AccountFilterSelect value={account} onChange={setAccount} />
          <button
            type="button"
            onClick={(): void => setIsEditMode((previous) => !previous)}
            aria-pressed={isEditMode}
            className="ml-auto shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
          >
            {isEditMode ? 'Done' : 'Edit layout'}
          </button>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="session">Session</TabsTrigger>
            <TabsTrigger value="tools">Tools</TabsTrigger>
            <TabsTrigger value="otel">Otel</TabsTrigger>
          </TabsList>

          <TabsContent value="session" className="space-y-4">
            <RegistryCardGrid
              manifest={sessionManifest}
              onManifestChange={setSessionManifest}
              isEditMode={isEditMode}
            />
          </TabsContent>

          <TabsContent value="tools" className="space-y-4">
            <RegistryCardGrid
              manifest={toolsManifest}
              onManifestChange={setToolsManifest}
              isEditMode={isEditMode}
            />
          </TabsContent>

          <TabsContent value="otel" className="space-y-4">
            <RegistryCardGrid
              manifest={otelManifest}
              onManifestChange={setOtelManifest}
              isEditMode={isEditMode}
            />
          </TabsContent>
        </Tabs>
      </div>
    </PageProvider>
  )
}
