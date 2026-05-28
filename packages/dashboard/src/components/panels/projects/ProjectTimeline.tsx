import type React from 'react'
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectTimeline } from '@/hooks/useQueries'
import { OUTCOME_LEGEND_COLORS } from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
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
 * Daily session outcomes for a single project — stacked bars plus a
 * success-rate headline, mirroring the main page `SessionOutcomesCard`.
 */
export function ProjectTimeline({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectTimeline(hash, range)
  if (isLoading) return <SkeletonCard />

  const daily = (data?.daily ?? []) as OutcomeDay[]
  const totals = OUTCOME_ORDER.reduce(
    (accumulator, key) => {
      accumulator[key] = daily.reduce((sum, row) => sum + (row[key] ?? 0), 0)
      return accumulator
    },
    {} as Record<(typeof OUTCOME_ORDER)[number], number>,
  )
  const totalSessions = OUTCOME_ORDER.reduce((sum, key) => sum + totals[key], 0)
  const successRate = totalSessions > 0 ? totals.ok / totalSessions : 0
  const hasData = totalSessions > 0

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Session Outcomes</CardTitle>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {hasData
                ? `${totalSessions} session${totalSessions === 1 ? '' : 's'} · ${totals.ok} ok`
                : 'no sessions in range'}
            </p>
          </div>
          {hasData && (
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
          )}
        </div>
      </CardHeader>

      {!hasData ? (
        <EmptyState message="No sessions in this range" />
      ) : (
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
      )}
    </Card>
  )
}
