import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AccountSwitcherCard } from '@/components/panels/command/AccountSwitcherCard'
import { AttentionBar } from '@/components/panels/command/AttentionBar'
import { KpiRow } from '@/components/panels/command/KpiRow'
import { LiveSessionsCard } from '@/components/panels/command/LiveSessionsCard'
import { SystemHealthStrip } from '@/components/panels/command/SystemHealthStrip'
import { AgentFanoutCard } from '@/components/panels/command/AgentFanoutCard'
import { CacheEfficiencyCard } from '@/components/panels/command/CacheEfficiencyCard'
import { CostByOutcomeCard } from '@/components/panels/command/CostByOutcomeCard'
import { EditAcceptanceCard } from '@/components/panels/command/EditAcceptanceCard'
import { HookActivityCard } from '@/components/panels/command/HookActivityCard'
import { PressurePanel } from '@/components/panels/command/PressurePanel'
import { ProductivityCard } from '@/components/panels/command/ProductivityCard'
import { ProjectBreakdownCard } from '@/components/panels/command/ProjectBreakdownCard'
import { SessionOutcomesCard } from '@/components/panels/command/SessionOutcomesCard'
import { ToolLatencyCard } from '@/components/panels/command/ToolLatencyCard'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'

type Range = 'today' | '24h' | '7d' | '30d'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as const),
  }),
  component: CommandPage,
})

function CommandPage() {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })

  return (
    <div className="space-y-6">
      <SystemHealthStrip />
      <AttentionBar />
      <KpiRow />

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

      <CollapsibleSection id="account-switcher" title="Account">
        <AccountSwitcherCard />
      </CollapsibleSection>

      <CollapsibleSection id="live-sessions" title="Live Sessions">
        <LiveSessionsCard />
      </CollapsibleSection>

      <CollapsibleSection id="token-usage" title="Token Usage">
        <TokensTimeline query={{ range }} />
      </CollapsibleSection>

      <CollapsibleSection id="observability" title="Observability">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CacheEfficiencyCard range={range} />
          <SessionOutcomesCard range={range} />
          <CostByOutcomeCard range={range} />
          <ToolLatencyCard range={range} className="sm:col-span-2" />
          <HookActivityCard range={range} />
          <ProjectBreakdownCard range={range} />
          <AgentFanoutCard range={range} />
          <EditAcceptanceCard range={range} />
          <ProductivityCard range={range} />
        </div>
      </CollapsibleSection>

      <CollapsibleSection id="pressure" title="System Pressure">
        <PressurePanel range={range} />
      </CollapsibleSection>
    </div>
  )
}
