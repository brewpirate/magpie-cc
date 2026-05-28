import type React from 'react'
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { ChartContainer } from '@/components/ui/Chart'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useCostByOutcome } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

/** Display config per session outcome — the human label and status color used for that outcome's bar and legend entry, keyed by the raw outcome value from the API. */
const OUTCOME_CONFIG = {
  ok: { label: 'OK', color: 'var(--color-status-green)' },
  errored: { label: 'Errored', color: 'var(--color-status-red)' },
  rate_limited: { label: 'Rate limited', color: 'var(--color-status-orange)' },
  truncated: { label: 'Truncated', color: 'var(--color-status-amber)' },
  unfinished: { label: 'Unfinished', color: 'var(--color-muted-foreground)' },
} as const

/** Fixed pixel height for the bar chart so the panel keeps a consistent footprint in the tokens-page grid regardless of how many outcomes have data. */
const CHART_HEIGHT_PX = 180

/** Fixed render order of outcome categories so the stacked bars and legend stay in a stable, meaningful sequence (clean → progressively worse) across renders. */
const OUTCOMES = [
  'ok',
  'errored',
  'rate_limited',
  'truncated',
  'unfinished',
] as const

/** Local cost formatter that keeps sub-cent figures legible (3 decimals down to a "<$0.001" floor) so small per-outcome spends in the tooltip don't all collapse to "$0.00". */
function fmtCost(value: number): string {
  if (value === 0) return '$0.00'
  if (value >= 1) return `$${value.toFixed(2)}`
  if (value >= 0.001) return `$${value.toFixed(3)}`
  return '<$0.001'
}

/** Shape of a single Recharts tooltip series entry as {@link OutcomeTooltip} consumes it — Recharts types this loosely, so we narrow to just the fields we read. */
type TooltipPayloadEntry = {
  name: string
  value: number
  color?: string
}

/** Hover card for a bar in the cost-by-outcome chart: lists the dollar spend attributed to each session outcome so an operator can see how much money went to errored, rate-limited or truncated runs versus clean ones. */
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

/**
 * Bar chart showing daily cost split by session outcome (ok / errored /
 * rate-limited / truncated). Hidden for custom date ranges and when no spend
 * data exists. Answers "how much did errors cost me this week?"
 */
export function CostByOutcomePanel({
  query,
}: {
  query: TokensQuery
}): React.ReactElement | null {
  const range = 'range' in query ? query.range : '7d'
  const { data, isLoading, isError, error } = useCostByOutcome(range)
  if (!('range' in query)) return null

  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="cost by outcome" />
  if (!data) return null

  const hasData = data.by_outcome.some((row) => row.total_cost > 0)
  if (!hasData) return null

  const activeOutcomes = OUTCOMES.filter((outcome) =>
    data.by_outcome.some(
      (row) => row.outcome === outcome && row.total_cost > 0,
    ),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cost by outcome</CardTitle>
        <CardDescription>
          How much spend went to sessions that errored, hit rate limits, or were
          truncated vs completed cleanly.
        </CardDescription>
      </CardHeader>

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

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-6 pb-4 text-xs">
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
    </Card>
  )
}
