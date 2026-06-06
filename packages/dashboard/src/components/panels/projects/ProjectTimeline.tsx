import type React from 'react'
import {
  OutcomeChartTooltip,
  OutcomesBarChart,
} from '@/components/charts/OutcomesBarChart'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { useProjectCardScope } from './useProjectCardScope'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { SuccessRatePercent } from '@/components/ui/SuccessRatePercent'
import { useProjectTimeline } from '@/hooks/useQueries'
import {
  foldOutcomeTotals,
  OUTCOME_LABEL,
  OUTCOME_LEGEND_COLORS,
  OUTCOME_ORDER,
} from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
import type { ProjectTimelineResponse } from '@/lib/schemas'

/** One day's outcome breakdown in the timeline: per-outcome session counts plus the day total, one stacked bar in the chart. */
interface OutcomeDay {
  date: string
  ok: number
  unfinished: number
  truncated: number
  rate_limited: number
  errored: number
  total: number
}

/**
 * Zeroed totals object used as the default when the body renders
 * before {@link foldTimeline} has computed real values. In practice
 * the body only runs inside {@link MagpieQueryCard}'s render-prop
 * (so the outer `folded` is guaranteed non-null), but TypeScript
 * cannot see that invariant — this default keeps the prop type
 * non-optional.
 */
const EMPTY_OUTCOME_TOTALS: Record<(typeof OUTCOME_ORDER)[number], number> = {
  ok: 0,
  unfinished: 0,
  truncated: 0,
  rate_limited: 0,
  errored: 0,
}

/** Aggregate folded once and shared between chrome + body. */
interface TimelineTotals {
  totals: Record<(typeof OUTCOME_ORDER)[number], number>
  totalSessions: number
  successRate: number
}

/**
 * Folds the per-day timeline into the totals + success-rate the chrome
 * needs, so chrome and body share one computation rather than running
 * the same reduce twice. Delegates the column-summing to the shared
 * {@link foldOutcomeTotals} and adds the success-rate ratio the chrome
 * tone-codes.
 */
function foldTimeline(data: ProjectTimelineResponse): TimelineTotals {
  const daily = (data.daily ?? []) as OutcomeDay[]
  const { totals, totalSessions } = foldOutcomeTotals(daily)
  const successRate = totalSessions > 0 ? totals.ok / totalSessions : 0
  return { totals, totalSessions, successRate }
}

/**
 * Body of the loaded card: stacked-bar chart + per-outcome legend
 * totals. Takes the already-folded `totals` / `totalSessions` from
 * {@link foldTimeline} (computed once in the wrapper) plus the raw
 * `daily` rows for the chart, so chrome and body share *one* fold
 * call per render — the wrapper has the only `foldTimeline(data)`
 * invocation in this file.
 */
function ProjectTimelineBody({
  daily,
  totals,
  totalSessions,
}: {
  daily: OutcomeDay[]
  totals: Record<(typeof OUTCOME_ORDER)[number], number>
  totalSessions: number
}): React.ReactElement {
  if (totalSessions === 0) {
    return <EmptyState message="No sessions in this range" />
  }
  return (
    <>
      <OutcomesBarChart
        daily={daily}
        tooltip={
          <OutcomeChartTooltip
            formatValue={(value: number) => value}
            formatLabel={formatShortDate}
          />
        }
        className="min-h-35"
      />
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
        {OUTCOME_ORDER.filter((key) => totals[key] > 0).map((key) => (
          <div key={key} className="flex items-center gap-2 font-mono text-xs">
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-sm"
              style={{ background: OUTCOME_LEGEND_COLORS[key] }}
            />
            <span className="truncate text-muted-foreground">
              {OUTCOME_LABEL[key]}
            </span>
            <span className="ml-auto text-foreground">{totals[key]}</span>
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * Projects-page panel charting daily session outcomes for the
 * project — stacked bars plus a success-rate headline, mirroring the
 * main page `SessionOutcomesCard`. Composes the Magpie card system:
 * {@link MagpieCard} owns chrome, {@link MagpieQueryCard} owns
 * lifecycle.
 */
export function ProjectTimeline(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped (#338): hash + range come from the project PageProvider.
  const { hash, range } = useProjectCardScope()
  const query = useProjectTimeline(hash, range)
  const { data } = query

  // Single fold call so chrome + body share one computation.
  // Subtitle is computed via if/else rather than a nested ternary to
  // keep biome:noNestedTernary happy and the branches readable.
  const folded = data ? foldTimeline(data) : null
  let subtitle: string | undefined
  if (folded == null) {
    subtitle = undefined
  } else if (folded.totalSessions === 0) {
    subtitle = 'no sessions in range'
  } else {
    subtitle = `${folded.totalSessions} session${folded.totalSessions === 1 ? '' : 's'} · ${folded.totals.ok} ok`
  }
  const actions =
    folded && folded.totalSessions > 0 ? (
      <SuccessRatePercent
        successRate={folded.successRate}
        caption="success rate"
      />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Session Outcomes"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={9}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="session outcomes">
        {(loaded: ProjectTimelineResponse): React.ReactElement => (
          <ProjectTimelineBody
            daily={(loaded.daily ?? []) as OutcomeDay[]}
            totals={folded?.totals ?? EMPTY_OUTCOME_TOTALS}
            totalSessions={folded?.totalSessions ?? 0}
          />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
