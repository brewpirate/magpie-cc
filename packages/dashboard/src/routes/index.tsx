import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useEffect } from 'react'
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
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 flex flex-col gap-4 lg:col-span-4">
            <AccountSwitcherCard />
            <UsageHistoryCard />
          </div>
          <div className="col-span-12 lg:col-span-4">
            <ClaudeStatusCard />
          </div>
          <div className="col-span-12 lg:col-span-4">
            <LiveSessionsCard />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Highlights" hint="all time" />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 sm:col-span-6 xl:col-span-4">
            <LongestSessionTile range="all" />
          </div>
          <div className="col-span-12 sm:col-span-6 xl:col-span-4">
            <HighestTokensTile range="all" />
          </div>
          <div className="col-span-12 sm:col-span-6 xl:col-span-4">
            <CleanRunTile range="30d" />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Token Usage" hint={range} />
        <TokensTimeline query={{ range }} />
      </section>

      <section>
        <SectionLabel label="Metrics" hint={range} />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 sm:col-span-6 xl:col-span-3">
            <CacheEfficiencyCard range={range} />
          </div>
          <div className="col-span-12 sm:col-span-6 xl:col-span-3">
            <EditAcceptanceCard range={range} />
          </div>
          <div className="col-span-12 sm:col-span-6 xl:col-span-3">
            <ProductivityCard range={range} />
          </div>
          <div className="col-span-12 sm:col-span-6 xl:col-span-3">
            <HookActivityCard range={range} />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Outcomes" hint={range} />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 xl:col-span-6">
            <SessionOutcomesCard range={range} />
          </div>
          <div className="col-span-12 xl:col-span-6">
            <CostByOutcomeCard range={range} />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Tools & Activity" hint={range} />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 xl:col-span-8">
            <ToolLatencyCard range={range} />
          </div>
          <div className="col-span-12 xl:col-span-4">
            <AgentFanoutCard range={range} />
          </div>
          <div className="col-span-12">
            <ProjectBreakdownCard range={range} />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="System Pressure" hint={range} />
        <PressurePanel range={range} />
      </section>
    </div>
  )
}
