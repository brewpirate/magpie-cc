import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useEffect } from 'react'
import { MagpieCardGrid } from '@/components/magpie/MagpieCardGrid'
import { useManifestState } from '@/hooks/useManifestState'
import { AccountSwitcherCard } from '@/components/panels/command/AccountSwitcherCard'
import { UsageHistoryCard } from '@/components/panels/command/UsageHistoryCard'
import { AgentFanoutCard } from '@/components/panels/command/AgentFanoutCard'
import { AttentionBar } from '@/components/panels/command/AttentionBar'
import { CacheEfficiencyCard } from '@/components/panels/command/CacheEfficiencyCard'
import { ClaudeStatusCard } from '@/components/panels/command/ClaudeStatusCard'
import { CostByOutcomeCard } from '@/components/panels/command/CostByOutcomeCard'
import { EditAcceptanceCard } from '@/components/panels/command/EditAcceptanceCard'
import { HookActivityCard } from '@/components/panels/command/HookActivityCard'
import { KpiRow } from '@/components/panels/command/KpiRow'
import { LiveSessionsCard } from '@/components/panels/command/LiveSessionsCard'
import { PressurePanel } from '@/components/panels/command/PressurePanel'
import { ProductivityCard } from '@/components/panels/command/ProductivityCard'
import { ProjectBreakdownCard } from '@/components/panels/command/ProjectBreakdownCard'
import { SessionOutcomesCard } from '@/components/panels/command/SessionOutcomesCard'
import { SystemHealthStrip } from '@/components/panels/command/SystemHealthStrip'
import { ToolLatencyCard } from '@/components/panels/command/ToolLatencyCard'
import { CleanRunTile } from '@/components/panels/main/CleanRunTile'
import { HighestTokensTile } from '@/components/panels/main/HighestTokensTile'
import { LongestSessionTile } from '@/components/panels/main/LongestSessionTile'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'
import type { StandardRange, TokensQuery } from '@/lib/schemas'

/** The time window the command-center dashboard aggregates its KPIs over. */
type Range = StandardRange

/** Range presets accepted by the `/` search param; anything else falls back to
 *  the persisted range or `7d`. */
const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

/**
 * Default manifest shared by every Main-page section's
 * MagpieCardGrid. Empty — each migrated card declares its own
 * `defaultColSpan`/`defaultRowSpan` via the MagpieCard props, so the
 * grid renders them in JSX order with declared spans until the user
 * drags / hides / collapses something. The first mutation
 * materializes manifest entries for the affected cards (and
 * synthetic entries for any unmentioned cards) via
 * `useManifestState`'s merge-on-mount.
 */
const EMPTY_DEFAULT_MANIFEST = [] as const

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : (getPersistedRange(VALID_RANGES) ?? ('7d' as const)),
  }),
  component: CommandPage,
})

/**
 * Renders the `/` command-center home screen: the top-level overview that
 * stitches together system health, the attention bar, KPI row, live-session
 * cards, and all-time highlight tiles. The landing page of the dashboard.
 */
function CommandPage(): React.ReactElement {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })

  // Persist the active range so other pages open in the same window.
  useEffect(() => {
    setPersistedRange(range)
  }, [range])

  const onRangeChange = (next: TokensQuery): void => {
    if ('range' in next) {
      navigate({ search: { range: next.range } }).catch(() => {})
    }
  }

  // Per-section manifest state for the Magpie-migrated grids. Each
  // section gets its own localStorage key (`main-<section-slug>`) so
  // a user's Metrics layout doesn't bleed into Outcomes, etc. Empty
  // default manifests mean cards render in JSX order with declared
  // spans until the user mutates something.
  const [metricsManifest, setMetricsManifest] = useManifestState({
    storageKey: 'main-metrics',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })
  const [outcomesManifest, setOutcomesManifest] = useManifestState({
    storageKey: 'main-outcomes',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })
  const [toolsManifest, setToolsManifest] = useManifestState({
    storageKey: 'main-tools',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })
  const [highlightsManifest, setHighlightsManifest] = useManifestState({
    storageKey: 'main-highlights',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })
  const [tokensManifest, setTokensManifest] = useManifestState({
    storageKey: 'main-tokens',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })
  const [pressureManifest, setPressureManifest] = useManifestState({
    storageKey: 'main-pressure',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })
  const [liveManifest, setLiveManifest] = useManifestState({
    storageKey: 'main-live',
    defaultManifest: EMPTY_DEFAULT_MANIFEST,
  })

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <SystemHealthStrip />
        <AttentionBar />
        <KpiRow />
      </div>

      <div className="sticky top-0 z-10 -mx-6 border-border border-y bg-background/85 px-6 py-2 backdrop-blur-md">
        <WindowControlBar
          value={{ range }}
          onChange={onRangeChange}
          showCwd={false}
          showCustom={false}
        />
      </div>

      <section>
        <SectionLabel label="Live" hint="now" />
        {/*
          Live section reproduces the original three-column layout with
          AccountSwitcher and UsageHistory stacked in col 1 (each
          colStart=1, rowSpan=1 — auto-row packing puts UsageHistory in
          row 2). ClaudeStatus spans cols 2-3 with rowSpan=2 so it
          matches the height of the col-1 stack. LiveSessions takes col
          4 with rowSpan=2 for the same reason.
        */}
        <MagpieCardGrid
          manifest={liveManifest}
          onManifestChange={setLiveManifest}
          draggable={false}
        >
          <AccountSwitcherCard
            id="account-switcher"
            defaultColStart={1}
            defaultRowStart={1}
            defaultColSpan={3}
            defaultRowSpan={1}
          />
          <UsageHistoryCard
            id="usage-history"
            defaultColStart={1}
            defaultRowStart={2}
            defaultColSpan={3}
            defaultRowSpan={1}
          />
          <ClaudeStatusCard
            id="claude-status"
            defaultColStart={4}
            defaultRowStart={1}
            defaultColSpan={6}
            defaultRowSpan={2}
          />
          <LiveSessionsCard
            id="live-sessions"
            defaultColStart={10}
            defaultRowStart={1}
            defaultColSpan={3}
            defaultRowSpan={2}
          />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Highlights" hint="all time" />
        <MagpieCardGrid
          manifest={highlightsManifest}
          onManifestChange={setHighlightsManifest}
        >
          <LongestSessionTile id="longest-session" range="all" />
          <HighestTokensTile id="highest-tokens" range="all" />
          <CleanRunTile id="clean-run" range="30d" />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Token Usage" hint={range} />
        <MagpieCardGrid
          manifest={tokensManifest}
          onManifestChange={setTokensManifest}
        >
          <TokensTimeline id="tokens-timeline" query={{ range }} />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Metrics" hint={range} />
        <MagpieCardGrid
          manifest={metricsManifest}
          onManifestChange={setMetricsManifest}
        >
          <CacheEfficiencyCard id="cache-efficiency" range={range} />
          <EditAcceptanceCard id="edit-acceptance" range={range} />
          <ProductivityCard id="productivity" range={range} />
          <HookActivityCard id="hook-activity" range={range} />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Outcomes" hint={range} />
        <MagpieCardGrid
          manifest={outcomesManifest}
          onManifestChange={setOutcomesManifest}
        >
          <SessionOutcomesCard id="session-outcomes" range={range} />
          <CostByOutcomeCard id="cost-by-outcome" range={range} />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Tools & Activity" hint={range} />
        <MagpieCardGrid
          manifest={toolsManifest}
          onManifestChange={setToolsManifest}
        >
          <ToolLatencyCard id="tool-latency" range={range} />
          <AgentFanoutCard id="agent-fanout" range={range} />
          <ProjectBreakdownCard id="project-breakdown" range={range} />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="System Pressure" hint={range} />
        <MagpieCardGrid
          manifest={pressureManifest}
          onManifestChange={setPressureManifest}
        >
          <PressurePanel id="system-pressure" range={range} />
        </MagpieCardGrid>
      </section>
    </div>
  )
}
