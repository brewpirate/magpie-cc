import type React from 'react'
import {
  OutcomeChartTooltip,
  OutcomesBarChart,
} from '@/components/charts/OutcomesBarChart'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import { SuccessRatePercent } from '@/components/ui/SuccessRatePercent'
import { useSessionOutcomes } from '@/hooks/useQueries'
import {
  foldOutcomeTotals,
  OUTCOME_LABEL,
  OUTCOME_LEGEND_COLORS,
  OUTCOME_ORDER,
} from '@/lib/chartConfigs'
import type { OutcomeDay } from '@/lib/schemas'

/**
 * Shape returned by `api.sessionOutcomes` — exposed as `{ daily }`
 * but no shared `SessionOutcomesResponse` type exists in the
 * schemas surface, so we inline the response type locally.
 */
interface SessionOutcomesResponse {
  daily: OutcomeDay[]
}

/**
 * Body of the loaded card: stacked-bar chart + per-outcome legend
 * row. Extracted so the {@link MagpieQueryCard} render-prop has a
 * clean call site and `data` is non-null by the contract of the
 * lifecycle wrapper.
 */
function SessionOutcomesBody({
  data,
}: {
  data: SessionOutcomesResponse
}): React.ReactElement {
  const daily = data.daily ?? []
  const { totals, totalSessions } = foldOutcomeTotals(daily)

  if (totalSessions === 0) {
    return (
      <EmptyState
        message="No sessions"
        detail="Run Claude Code to see outcomes."
      />
    )
  }

  return (
    <>
      <OutcomesBarChart
        daily={daily}
        tooltip={<OutcomeChartTooltip formatValue={(value: number) => value} />}
      />
      <div className="mt-3 grid @2xl/card:grid-cols-3 @sm/card:grid-cols-2 grid-cols-1 gap-x-3 gap-y-1">
        {OUTCOME_ORDER.filter((key) => totals[key] > 0).map((key) => {
          const value = totals[key]
          const share = (value / totalSessions) * 100
          return (
            <div
              key={key}
              className="flex items-center gap-2 font-mono text-xs"
            >
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-sm"
                style={{ background: OUTCOME_LEGEND_COLORS[key] }}
              />
              <span className="truncate text-muted-foreground">
                {OUTCOME_LABEL[key]}
              </span>
              <span className="ml-auto text-foreground">{value}</span>
              <span className="w-9 text-right text-muted-foreground">
                {share.toFixed(0)}%
              </span>
            </div>
          )
        })}
      </div>
    </>
  )
}

/**
 * Stacked bar chart of daily session outcomes with success-rate
 * summary and an inline legend keyed by outcome. Composes the Magpie
 * card system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function SessionOutcomesCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, ...gridProps } = props
  // Active window from page context (uniform card-library signature,
  // #338 Slice 1) — the card always renders inside a <PageProvider>.
  const { range } = usePageContext()
  const query = useSessionOutcomes(range)
  const { data } = query

  // Pre-compute the chrome figures so the subtitle and actions slot
  // share the same source of truth. `null` when there are no
  // sessions in the range — the body's EmptyState carries the
  // explanation without competing chrome.
  const { totals, totalSessions } = foldOutcomeTotals(data?.daily ?? [])
  const successRate = totalSessions > 0 ? totals.ok / totalSessions : 0
  const hasMeaningfulData = data !== undefined && totalSessions > 0

  // Three-state subtitle: undefined while loading, "no sessions in
  // range" when data has landed but is empty, the count + rate when
  // data is meaningful. Computed step-by-step so the nested-ternary
  // gate doesn't fire.
  let subtitle: string | undefined
  if (hasMeaningfulData) {
    subtitle = `${totalSessions} sessions · success rate ${(successRate * 100).toFixed(0)}%`
  } else if (data !== undefined) {
    subtitle = 'no sessions in range'
  } else {
    subtitle = undefined
  }

  const actions = hasMeaningfulData ? (
    <SuccessRatePercent
      successRate={successRate}
      caption={`${totals.ok} ok / ${totalSessions}`}
    />
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Session Outcomes"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={6}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="session outcomes">
        {(loaded: SessionOutcomesResponse): React.ReactElement => (
          <SessionOutcomesBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
