import type React from 'react'
import { Bar, BarChart, XAxis } from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { EmptyState } from '@/components/ui/Skeleton'
import { useSessionOutcomes } from '@/hooks/useQueries'
import type { SessionOutcomesResponse } from '@/lib/api'
import { OUTCOME_CHART_CONFIG } from '@/lib/chartConfigs'
import type { StandardRange } from '@/lib/schemas'

/**
 * Per-outcome totals across the visible window — drives the small legend
 * strip rendered both in the actions slot (headline) and the body
 * (per-bar reference).
 */
interface OutcomeTotals {
  ok: number
  errored: number
  truncated: number
  rate_limited: number
  unfinished: number
}

/** Sums up the per-day outcome breakdown to a single OutcomeTotals shape. */
function foldTotals(data: SessionOutcomesResponse): OutcomeTotals {
  const daily = data.daily ?? []
  return daily.reduce<OutcomeTotals>(
    (accumulator, day) => ({
      ok: accumulator.ok + day.ok,
      errored: accumulator.errored + day.errored,
      truncated: accumulator.truncated + day.truncated,
      rate_limited: accumulator.rate_limited + day.rate_limited,
      unfinished: accumulator.unfinished + day.unfinished,
    }),
    { ok: 0, errored: 0, truncated: 0, rate_limited: 0, unfinished: 0 },
  )
}

/**
 * Headline outcome-totals block rendered in MagpieCard's actions slot.
 * Mirrors the row that used to live inside CardHeader so the four
 * coloured tallies stay visible at a glance from the card chrome.
 */
function OutcomeTotalsActions({
  totals,
}: {
  totals: OutcomeTotals
}): React.ReactElement {
  return (
    <div className="flex flex-wrap gap-4">
      {(
        [
          ['ok', totals.ok, 'var(--color-status-green)'],
          ['truncated', totals.truncated, 'var(--color-status-orange)'],
          ['rate-limited', totals.rate_limited, 'var(--color-status-amber)'],
          ['errored', totals.errored, 'var(--color-status-red)'],
        ] as [string, number, string][]
      ).map(([label, value, color]) => (
        <div key={label} className="flex flex-col text-right">
          <span className="text-muted-foreground text-xs">{label}</span>
          <span className="font-bold font-mono text-sm" style={{ color }}>
            {value}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Body of the loaded card: stacked-bar chart of per-day outcomes. */
function ChartsStripBody({
  data,
}: {
  data: SessionOutcomesResponse
}): React.ReactElement {
  const daily = data.daily ?? []
  if (daily.length === 0) {
    return (
      <EmptyState
        message="No outcome data"
        detail="Run Claude Code to populate."
      />
    )
  }
  return (
    <div style={{ height: 100 }}>
      <ChartContainer config={OUTCOME_CHART_CONFIG} className="h-full w-full">
        <BarChart data={daily} barSize={8}>
          <XAxis
            dataKey="date"
            tick={{ fontSize: 10 }}
            axisLine={false}
            tickLine={false}
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="ok" stackId="a" fill="var(--color-ok)" />
          <Bar
            dataKey="unfinished"
            stackId="a"
            fill="var(--color-unfinished)"
          />
          <Bar dataKey="truncated" stackId="a" fill="var(--color-truncated)" />
          <Bar
            dataKey="rate_limited"
            stackId="a"
            fill="var(--color-rate_limited)"
          />
          <Bar dataKey="errored" stackId="a" fill="var(--color-errored)" />
        </BarChart>
      </ChartContainer>
    </div>
  )
}

/**
 * Activity-page Session Outcomes panel: a stacked bar chart of per-day
 * session outcomes (ok / truncated / rate-limited / errored / unfinished)
 * for the selected range, with per-outcome totals as the headline figure.
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function ChartsStrip(
  props: { id: string; range: StandardRange } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, range, ...gridProps } = props
  const query = useSessionOutcomes(range)
  const { data } = query
  const actions =
    data !== undefined ? (
      <OutcomeTotalsActions totals={foldTotals(data)} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Session Outcomes"
      actions={actions}
      defaultColSpan={4}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="session outcomes" />
        )}
      >
        {(loaded: SessionOutcomesResponse): React.ReactElement => (
          <ChartsStripBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
