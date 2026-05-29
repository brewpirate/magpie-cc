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
import { useProjectTimeline } from '@/hooks/useQueries'
import { OUTCOME_LEGEND_COLORS } from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
import type { ProjectTimelineResponse } from '@/lib/schemas'
import { ratioTone } from '@/lib/tone'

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

/** Fixed stacking order of outcome categories so the bar segments and legend stay in a stable, best-to-worst sequence across renders. */
const OUTCOME_ORDER = [
  'ok',
  'unfinished',
  'truncated',
  'rate_limited',
  'errored',
] as const

/** Human-facing label for each outcome category in {@link OUTCOME_ORDER}, used in the tooltip and legend. */
const OUTCOME_LABEL: Record<(typeof OUTCOME_ORDER)[number], string> = {
  ok: 'OK',
  unfinished: 'Unfinished',
  truncated: 'Truncated',
  rate_limited: 'Rate limited',
  errored: 'Errored',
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
 * the same reduce twice.
 */
function foldTimeline(data: ProjectTimelineResponse): TimelineTotals {
  const daily = (data.daily ?? []) as OutcomeDay[]
  const totals = OUTCOME_ORDER.reduce(
    (accumulator, key) => {
      accumulator[key] = daily.reduce((sum, row) => sum + (row[key] ?? 0), 0)
      return accumulator
    },
    {} as Record<(typeof OUTCOME_ORDER)[number], number>,
  )
  const totalSessions = OUTCOME_ORDER.reduce((sum, key) => sum + totals[key], 0)
  const successRate = totalSessions > 0 ? totals.ok / totalSessions : 0
  return { totals, totalSessions, successRate }
}

/**
 * Custom Recharts hover tooltip for the outcome timeline: shows the
 * hovered day's date and the count for each outcome category that has a
 * value. Returns null when Recharts has no active bar.
 */
function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ value?: number; dataKey?: string }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const total = payload.reduce(
    (sum, payloadEntry) => sum + (payloadEntry.value ?? 0),
    0,
  )
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-[10px] text-muted-foreground">
        {label ? formatShortDate(label) : ''}
      </p>
      <div className="space-y-0.5">
        {payload
          .filter((payloadEntry) => (payloadEntry.value ?? 0) > 0)
          .map((payloadEntry) => (
            <div
              key={payloadEntry.dataKey}
              className="flex items-center gap-2 font-mono text-[10px]"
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
          <div className="mt-1 flex border-border border-t pt-1 font-mono text-[10px] text-muted-foreground">
            <span>total</span>
            <span className="ml-auto text-foreground">{total}</span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/**
 * Headline success-rate block rendered in MagpieCard's actions slot,
 * tone-coded by {@link ratioTone} so the chrome carries the health
 * signal even before the stacked bars below render.
 */
function SuccessRateActions({
  successRate,
}: {
  successRate: number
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
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        success rate
      </p>
    </div>
  )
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
      <div className="min-h-35 flex-1">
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
        {OUTCOME_ORDER.filter((key) => totals[key] > 0).map((key) => (
          <div
            key={key}
            className="flex items-center gap-2 font-mono text-[10px]"
          >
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
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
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
      <SuccessRateActions successRate={folded.successRate} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Session Outcomes"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={3}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="session outcomes" />
        )}
      >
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
