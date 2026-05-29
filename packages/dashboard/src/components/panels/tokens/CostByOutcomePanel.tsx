import type React from 'react'
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartContainer } from '@/components/ui/Chart'
import { EmptyState } from '@/components/ui/Skeleton'
import { useCostByOutcome } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import type { CostByOutcomeResponse } from '@/lib/schemas'

/** Display config per session outcome. */
const OUTCOME_CONFIG = {
  ok: { label: 'OK', color: 'var(--color-status-green)' },
  errored: { label: 'Errored', color: 'var(--color-status-red)' },
  rate_limited: { label: 'Rate limited', color: 'var(--color-status-orange)' },
  truncated: { label: 'Truncated', color: 'var(--color-status-amber)' },
  unfinished: { label: 'Unfinished', color: 'var(--color-muted-foreground)' },
} as const

/** Fixed pixel height for the bar chart so the panel keeps a consistent footprint in the tokens-page grid regardless of how many outcomes have data. */
const CHART_HEIGHT_PX = 180

/** Fixed render order of outcome categories so the stacked bars and legend stay in a stable, meaningful sequence. */
const OUTCOMES = [
  'ok',
  'errored',
  'rate_limited',
  'truncated',
  'unfinished',
] as const

/** Local cost formatter that keeps sub-cent figures legible. */
function fmtCost(value: number): string {
  if (value === 0) return '$0.00'
  if (value >= 1) return `$${value.toFixed(2)}`
  if (value >= 0.001) return `$${value.toFixed(3)}`
  return '<$0.001'
}

/** Shape of a single Recharts tooltip series entry. */
type TooltipPayloadEntry = {
  name: string
  value: number
  color?: string
}

/** Hover card for a bar in the cost-by-outcome chart. */
function OutcomeTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: TooltipPayloadEntry[]
  label?: string
}): React.ReactElement | null {
  if (!(active && payload?.length)) return null
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-foreground">{label}</p>
      {payload.map((payloadEntry) => (
        <div key={payloadEntry.name} className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ background: payloadEntry.color }}
          />
          <span className="text-muted-foreground">
            {OUTCOME_CONFIG[payloadEntry.name as keyof typeof OUTCOME_CONFIG]
              ?.label ?? payloadEntry.name}
          </span>
          <span className="font-medium text-foreground">
            {fmtCost(payloadEntry.value)}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Body of the loaded card: stacked-bar chart + per-outcome legend. */
function CostByOutcomeBody({
  data,
}: {
  data: CostByOutcomeResponse
}): React.ReactElement {
  const hasData = data.by_outcome.some((row) => row.total_cost > 0)
  if (!hasData) {
    return <EmptyState message="No spend by outcome in this window" />
  }
  const activeOutcomes = OUTCOMES.filter((outcome) =>
    data.by_outcome.some(
      (row) => row.outcome === outcome && row.total_cost > 0,
    ),
  )
  return (
    <>
      {data.daily.length > 0 && (
        <div style={{ height: CHART_HEIGHT_PX }}>
          <ChartContainer config={OUTCOME_CONFIG} className="h-full w-full">
            <BarChart
              data={data.daily}
              margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value: string) => value.slice(5)}
              />
              <YAxis
                tickFormatter={fmtCost}
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip content={<OutcomeTooltip />} />
              {OUTCOMES.map((outcome) => (
                <Bar
                  key={outcome}
                  dataKey={outcome}
                  stackId="a"
                  fill={`var(--color-${outcome})`}
                />
              ))}
            </BarChart>
          </ChartContainer>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {activeOutcomes.map((outcome) => {
          const row = data.by_outcome.find(
            (outcomeRow) => outcomeRow.outcome === outcome,
          )
          if (!row) return null
          return (
            <div key={outcome} className="flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ background: OUTCOME_CONFIG[outcome].color }}
              />
              <span className="text-muted-foreground">
                {OUTCOME_CONFIG[outcome].label}
              </span>
              <span className="font-medium text-foreground">
                {fmtCost(row.total_cost)}
              </span>
              <span className="text-muted-foreground">
                ({row.session_count} sessions)
              </span>
            </div>
          )
        })}
      </div>
    </>
  )
}

/**
 * Bar chart showing daily cost split by session outcome (ok /
 * errored / rate-limited / truncated). Answers "how much did errors
 * cost me this week?" Composes the Magpie card system:
 * {@link MagpieCard} owns chrome, {@link MagpieQueryCard} owns
 * lifecycle.
 */
export function CostByOutcomePanel(
  props: { id: string; query: TokensQuery } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, query: tokensQuery, ...gridProps } = props
  // Fall back to '7d' when the active window is custom — the body
  // renders an empty state in that case rather than the panel
  // disappearing entirely (so the operator can still see the
  // affordance and hide it themselves via the chrome controls).
  const resolvedRange = 'range' in tokensQuery ? tokensQuery.range : '7d'
  const isCustomWindow = !('range' in tokensQuery)
  const query = useCostByOutcome(resolvedRange)

  return (
    <MagpieCard
      id={id}
      title="Cost by outcome"
      subtitle="How much spend went to sessions that errored, hit rate limits, or were truncated vs completed cleanly."
      defaultColSpan={2}
      {...gridProps}
    >
      {isCustomWindow ? (
        <EmptyState
          message="Custom date range"
          detail="Cost-by-outcome requires a named range (today/24h/7d/30d). Switch back to a preset to see this data."
        />
      ) : (
        <MagpieQueryCard
          query={query}
          errorFallback={(error: Error): React.ReactElement => (
            <ErrorState error={error} label="cost by outcome" />
          )}
        >
          {(loaded: CostByOutcomeResponse): React.ReactElement => (
            <CostByOutcomeBody data={loaded} />
          )}
        </MagpieQueryCard>
      )}
    </MagpieCard>
  )
}
