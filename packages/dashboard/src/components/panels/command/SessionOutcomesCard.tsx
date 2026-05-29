import type React from 'react'
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useSessionOutcomes } from '@/hooks/useQueries'
import { OUTCOME_LEGEND_COLORS } from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
import type { OutcomeDay, StandardRange } from '@/lib/schemas'

/**
 * Shape returned by `api.sessionOutcomes` — exposed as `{ daily }`
 * but no shared `SessionOutcomesResponse` type exists in the
 * schemas surface, so we inline the response type locally.
 */
interface SessionOutcomesResponse {
  daily: OutcomeDay[]
}
import { ratioTone } from '@/lib/tone'

/** Local alias for the shared {@link StandardRange} preset union; lets this card refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. */
type Range = StandardRange

/**
 * Fixed stacking order of outcomes in each day's bar (clean at the
 * base, progressively worse upward), so the stack reads consistently
 * and the legend matches the bars across renders.
 */
const OUTCOME_ORDER = [
  'ok',
  'unfinished',
  'truncated',
  'rate_limited',
  'errored',
] as const

/**
 * Human label per outcome shown in the legend and tooltip,
 * translating the raw API outcome values into readable words.
 */
const OUTCOME_LABEL: Record<(typeof OUTCOME_ORDER)[number], string> = {
  ok: 'OK',
  unfinished: 'Unfinished',
  truncated: 'Truncated',
  rate_limited: 'Rate limited',
  errored: 'Errored',
}

/** Hover card for a bar in the session-outcomes chart: lists each outcome's session count for that day plus the running total, so an operator can read how a day's runs split between clean and failed outcomes. */
function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number; dataKey?: string }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const total = payload.reduce(
    (sum, payloadEntry) => sum + (payloadEntry.value ?? 0),
    0,
  )
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-muted-foreground text-xs">{label}</p>
      <div className="space-y-0.5">
        {payload
          .filter((payloadEntry) => (payloadEntry.value ?? 0) > 0)
          .map((payloadEntry) => (
            <div
              key={payloadEntry.dataKey ?? payloadEntry.name}
              className="flex items-center gap-2 font-mono"
            >
              <span
                className="size-1.5 rounded-sm"
                style={{
                  background:
                    OUTCOME_LEGEND_COLORS[payloadEntry.dataKey ?? ''] ??
                    'var(--muted-foreground)',
                }}
              />
              <span className="text-muted-foreground">
                {payloadEntry.dataKey}
              </span>
              <span className="ml-auto text-foreground">
                {payloadEntry.value}
              </span>
            </div>
          ))}
        {total > 0 && (
          <div className="mt-1 flex border-border border-t pt-1 font-mono text-muted-foreground">
            <span>total</span>
            <span className="ml-auto text-foreground">{total}</span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/**
 * Headline success-rate block rendered in {@link MagpieCard}'s
 * actions slot. Lives at the right of the card header so the
 * operator's eye lands on the success rate first.
 */
function SuccessRateActions({
  successRate,
  okCount,
  totalSessions,
}: {
  successRate: number
  okCount: number
  totalSessions: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={cn(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          ratioTone(successRate),
        )}
      >
        {Math.round(successRate * 100)}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        {okCount} ok / {totalSessions}
      </p>
    </div>
  )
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
  const totals = OUTCOME_ORDER.reduce(
    (accumulator, key) => {
      accumulator[key] = daily.reduce(
        (sum, dailyRow) => sum + (dailyRow[key] ?? 0),
        0,
      )
      return accumulator
    },
    {} as Record<(typeof OUTCOME_ORDER)[number], number>,
  )
  const totalSessions = OUTCOME_ORDER.reduce((sum, key) => sum + totals[key], 0)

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
      <div className="min-h-36 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={daily}
            barCategoryGap="20%"
            margin={{ top: 4, right: 4, bottom: 0, left: -24 }}
          >
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              width={28}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
              content={<ChartTooltipContent />}
            />
            {OUTCOME_ORDER.map((key) => (
              <Bar
                key={key}
                dataKey={key}
                stackId="a"
                fill={OUTCOME_LEGEND_COLORS[key]}
                radius={key === 'errored' ? [2, 2, 0, 0] : 0}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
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
  props: { id: string; range: Range } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, range, ...gridProps } = props
  const query = useSessionOutcomes(range)
  const { data } = query

  // Pre-compute the chrome figures so the subtitle and actions slot
  // share the same source of truth. `null` when there are no
  // sessions in the range — the body's EmptyState carries the
  // explanation without competing chrome.
  const totals = OUTCOME_ORDER.reduce(
    (accumulator, key) => {
      accumulator[key] = (data?.daily ?? []).reduce(
        (sum, dailyRow) => sum + (dailyRow[key] ?? 0),
        0,
      )
      return accumulator
    },
    {} as Record<(typeof OUTCOME_ORDER)[number], number>,
  )
  const totalSessions = OUTCOME_ORDER.reduce((sum, key) => sum + totals[key], 0)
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
    <SuccessRateActions
      successRate={successRate}
      okCount={totals.ok}
      totalSessions={totalSessions}
    />
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Session Outcomes"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="session outcomes" />
        )}
      >
        {(loaded: SessionOutcomesResponse): React.ReactElement => (
          <SessionOutcomesBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
