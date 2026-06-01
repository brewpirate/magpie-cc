import type React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useEditDecisions, useEditMisses } from '@/hooks/useQueries'
import type {
  EditDecisionsByToolRow,
  EditDecisionsResponse,
  EditMissesResponse,
  StandardRange,
} from '@/lib/schemas'
import { acceptRateTone, errorRateTone } from '@/lib/tone'

/** Local alias for the shared {@link StandardRange} preset union; lets this card refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. */
type Range = StandardRange

/**
 * Span in days of each preset window; the card densifies its
 * sparkline to this many points so the line always fills the
 * selected window even when the server returns sparse buckets.
 */
const RANGE_DAYS: Record<Range, number> = {
  today: 1,
  '24h': 1,
  '7d': 7,
  '30d': 30,
}

/**
 * Builds the day-bucket key used to align this card's densified
 * series with the server's buckets; done in local time on purpose so
 * a late-evening session lands on the right calendar day rather than
 * slipping a day via UTC.
 */
function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Fills the daily edit-volume series with zero-valued points for any
 * day the server returned no row, so the sparkline shows a continuous
 * range-length baseline instead of collapsing gaps and distorting the
 * trend.
 */
function densifyMissesSeries(
  daily: EditMissesResponse['daily'],
  days: number,
): Array<{ date: string; value: number }> {
  const byDate = new Map<string, number>()
  for (const dailyRow of daily) byDate.set(dailyRow.date, dailyRow.total_edits)
  const series: Array<{ date: string; value: number }> = []
  const now = new Date()
  for (let dayOffset = days - 1; dayOffset >= 0; dayOffset--) {
    const date = new Date(now)
    date.setDate(now.getDate() - dayOffset)
    const key = isoDay(date)
    series.push({ date: key, value: byDate.get(key) ?? 0 })
  }
  return series
}

/**
 * Per-tool accept/reject tally with a derived acceptance rate, used
 * to render one progress-bar row per tool in the card.
 */
interface PerToolSummary {
  tool: string
  accepted: number
  rejected: number
  total: number
  rate: number
}

/**
 * Collapses raw per-tool accept/reject rows into one summary per tool
 * with a computed acceptance rate, sorted by volume so the busiest
 * tools surface first in the card's per-tool breakdown.
 */
function summariseByTool(rows: EditDecisionsByToolRow[]): PerToolSummary[] {
  const summaryByTool = new Map<string, PerToolSummary>()
  for (const decisionRow of rows) {
    const entry = summaryByTool.get(decisionRow.tool_name) ?? {
      tool: decisionRow.tool_name,
      accepted: 0,
      rejected: 0,
      total: 0,
      rate: 0,
    }
    if (decisionRow.decision === 'accept') entry.accepted += decisionRow.count
    else entry.rejected += decisionRow.count
    entry.total = entry.accepted + entry.rejected
    entry.rate = entry.total > 0 ? entry.accepted / entry.total : 0
    summaryByTool.set(decisionRow.tool_name, entry)
  }
  return Array.from(summaryByTool.values()).sort(
    (first, second) => second.total - first.total,
  )
}

/**
 * Headline percentage block rendered in {@link MagpieCard}'s actions
 * slot. Lives at the right of the card header so the operator's eye
 * lands on the accept-rate first; the smaller "accept rate" label
 * underneath disambiguates what the percentage measures.
 */
function AcceptRateActions({
  acceptRate,
}: {
  acceptRate: number
}): React.ReactElement {
  const acceptPct = Math.round(acceptRate * 100)
  return (
    <div className="text-right">
      <p
        className={mergeClassNames(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          acceptRateTone(acceptRate),
        )}
      >
        {acceptPct}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        accept rate
      </p>
    </div>
  )
}

/**
 * Body of the loaded card: per-tool acceptance bars + volume
 * sparkline + optional failure-rate footer. Extracted as its own
 * component so the {@link MagpieQueryCard} render-prop has a clean
 * call site and the body's `decisions` data is non-null by the
 * contract of the lifecycle wrapper.
 *
 * The two empty states ("no decisions" and "low sample") are handled
 * here rather than via `isEmpty` because they need distinct messages
 * — a single `isEmpty` predicate can't differentiate.
 */
function EditAcceptanceBody({
  decisions,
  range,
}: {
  decisions: EditDecisionsResponse
  range: Range
}): React.ReactElement {
  // Secondary misses query is non-blocking — sparkline + failure
  // footer render only when the data lands, but the per-tool bars
  // don't wait on it.
  const { data: misses } = useEditMisses(range)

  const total = decisions.total ?? 0
  const acceptRate = decisions.accept_rate
  if (acceptRate == null || total === 0) {
    return (
      <EmptyState
        message="No edit decisions yet"
        detail="Enable OTEL to see acceptance data."
      />
    )
  }
  if (decisions.low_sample === true) {
    return (
      <EmptyState
        message="Low sample"
        detail="Need at least 10 tool_decision events."
      />
    )
  }

  const perTool = summariseByTool(decisions.by_tool ?? [])
  const days = RANGE_DAYS[range]
  const sparkSeries = misses ? densifyMissesSeries(misses.daily, days) : []
  const sparkMax = sparkSeries.reduce(
    (max, point) => Math.max(max, point.value),
    0,
  )
  const failureRate = misses?.failure_rate ?? null
  const failurePct = failureRate != null ? failureRate * 100 : null
  const showFailures =
    misses != null && !misses.low_sample && failureRate != null

  return (
    <>
      <div className="space-y-2">
        {perTool.map((toolRow) => {
          const acceptShare =
            toolRow.total > 0 ? toolRow.accepted / toolRow.total : 0
          const rejectShare =
            toolRow.total > 0 ? toolRow.rejected / toolRow.total : 0
          return (
            <div key={toolRow.tool} className="space-y-1">
              <div className="flex items-baseline justify-between font-mono text-xs">
                <span className="text-foreground">{toolRow.tool}</span>
                <span className="text-muted-foreground tabular-nums">
                  <span className={acceptRateTone(toolRow.rate)}>
                    {Math.round(toolRow.rate * 100)}%
                  </span>
                  <span className="ml-2 text-xs">
                    {toolRow.accepted}/{toolRow.total}
                  </span>
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-status-green/70"
                  style={{ width: `${acceptShare * 100}%` }}
                />
                {rejectShare > 0 && (
                  <div
                    className="h-full bg-status-red/70"
                    style={{ width: `${rejectShare * 100}%` }}
                  />
                )}
              </div>
            </div>
          )
        })}
      </div>

      {(sparkMax > 0 || showFailures) && (
        <div className="mt-auto space-y-3 pt-3">
          {sparkMax > 0 && (
            <div className="grid grid-cols-[minmax(0,5rem)_1fr_auto] items-center gap-3">
              <span className="kicker">Volume</span>
              <div className="h-6 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={sparkSeries}
                    margin={{ top: 2, right: 0, bottom: 2, left: 0 }}
                  >
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="var(--primary)"
                      strokeWidth={1.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <span className="w-12 text-right font-mono text-foreground text-xs tabular-nums">
                {misses?.total_edits.toLocaleString() ?? 0}
              </span>
            </div>
          )}
          {showFailures && failurePct != null && (
            <div className="flex items-baseline justify-between border-border border-t pt-2 font-mono text-xs">
              <span className="text-muted-foreground uppercase tracking-wider">
                Edit failures
              </span>
              <span
                className={mergeClassNames(
                  'tabular-nums',
                  errorRateTone(failureRate ?? 0, 'text-status-green'),
                )}
              >
                {failurePct.toFixed(failurePct < 1 ? 1 : 0)}%
                <span className="ml-1 text-muted-foreground">
                  ({misses.failure_count}/{misses.total_edits})
                </span>
              </span>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/**
 * Command-page card showing the operator's edit-acceptance rate over
 * the selected range — what percentage of Claude Code's proposed
 * edits the user accepted vs. rejected. Drives "is the agent
 * on-task" telemetry.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns the
 * chrome (title + data-derived subtitle/actions + grid span), and
 * {@link MagpieQueryCard} owns the lifecycle (skeleton / error /
 * loaded). The primary hook is called once at panel scope so both
 * layers consume the same `UseQueryResult`. Subtitle and the
 * headline percent block render only when the data is real
 * (`total > 0` AND not `low_sample`) — empty states show only the
 * card title.
 */
export function EditAcceptanceCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). The `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, ...gridProps } = props
  // Active window from page context (uniform card-library signature,
  // #338 Slice 1) — the card always renders inside a <PageProvider>.
  const { range } = usePageContext()
  const query = useEditDecisions(range)
  const { data: decisions } = query

  // Derive the header chrome from the same `decisions` the body will
  // see. The headline percent block is the operator's primary signal,
  // so it lives in the actions slot ONLY when the data is meaningful
  // (total > 0 AND not low-sample); in empty states the header stays
  // bare and the body's EmptyState carries the explanation.
  //
  // The chrome block is computed with a typed `chromeData` local so
  // the renderer can read `chromeData.acceptRate` without a non-null
  // assertion — the narrowing is done once, here, instead of being
  // restated at each call site.
  const chromeData =
    decisions !== undefined &&
    decisions.accept_rate != null &&
    (decisions.total ?? 0) > 0 &&
    decisions.low_sample !== true
      ? {
          acceptRate: decisions.accept_rate,
          accepted: decisions.accepted ?? 0,
          total: decisions.total ?? 0,
        }
      : null

  const subtitle =
    chromeData !== null
      ? `${chromeData.accepted.toLocaleString()} of ${chromeData.total.toLocaleString()} accepted`
      : undefined

  const actions =
    chromeData !== null ? (
      <AcceptRateActions acceptRate={chromeData.acceptRate} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Edit Acceptance"
      subtitle={subtitle}
      actions={actions}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="edit acceptance">
        {(loaded: EditDecisionsResponse): React.ReactElement => (
          <EditAcceptanceBody decisions={loaded} range={range} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
