import type React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useEditDecisions, useEditMisses } from '@/hooks/useQueries'
import type {
  StandardRange,
  EditDecisionsByToolRow,
  EditMissesResponse,
} from '@/lib/schemas'
import { acceptRateTone, errorRateTone } from '@/lib/tone'

/** Local alias for the shared {@link StandardRange} preset union; lets this card refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. */
// Local alias for the shared range-preset union so the card's prop and lookup
// tables read against a short name while staying tied to the core vocabulary.
type Range = StandardRange

/** Span in days of each preset window; the card densifies its sparkline to this many points so the line always fills the selected window even when the server returns sparse buckets. */
// Number of days each preset range spans, used to size the densified sparkline
// so the series always covers the full selected window even when sparse.
const RANGE_DAYS: Record<Range, number> = {
  today: 1,
  '24h': 1,
  '7d': 7,
  '30d': 30,
}

/** Builds the day-bucket key used to align this card's densified series with the server's buckets; done in local time on purpose so a late-evening session lands on the right calendar day rather than slipping a day via UTC. */
// Formats a date as a local-time `YYYY-MM-DD` key so the densified series
// matches the server's day buckets without UTC offset drift from `toISOString`.
function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Fills the daily edit-volume series with zero-valued points for any day the
 * server returned no row, so the sparkline shows a continuous range-length
 * baseline instead of collapsing gaps and distorting the trend.
 */
function densifyMissesSeries(
  daily: EditMissesResponse['daily'],
  days: number,
): Array<{ date: string; value: number }> {
  const byDate = new Map<string, number>()
  for (const row of daily) byDate.set(row.date, row.total_edits)
  const series: Array<{ date: string; value: number }> = []
  const now = new Date()
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(now)
    date.setDate(now.getDate() - offset)
    const key = isoDay(date)
    series.push({ date: key, value: byDate.get(key) ?? 0 })
  }
  return series
}

/**
 * Per-tool accept/reject tally with a derived acceptance rate, used to render
 * one progress-bar row per tool in the card.
 */
interface PerToolSummary {
  tool: string
  accepted: number
  rejected: number
  total: number
  rate: number
}

/**
 * Collapses raw per-tool accept/reject rows into one summary per tool with a
 * computed acceptance rate, sorted by volume so the busiest tools surface
 * first in the card's per-tool breakdown.
 */
function summariseByTool(rows: EditDecisionsByToolRow[]): PerToolSummary[] {
  const map = new Map<string, PerToolSummary>()
  for (const row of rows) {
    const entry = map.get(row.tool_name) ?? {
      tool: row.tool_name,
      accepted: 0,
      rejected: 0,
      total: 0,
      rate: 0,
    }
    if (row.decision === 'accept') entry.accepted += row.count
    else entry.rejected += row.count
    entry.total = entry.accepted + entry.rejected
    entry.rate = entry.total > 0 ? entry.accepted / entry.total : 0
    map.set(row.tool_name, entry)
  }
  return Array.from(map.values()).sort(
    (first, second) => second.total - first.total,
  )
}

/**
 * Command-page card showing the operator's edit-acceptance rate over the
 * selected range — what percentage of Claude Code's proposed edits the
 * user accepted vs. rejected. Drives "is the agent on-task" telemetry.
 */
export function EditAcceptanceCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data: decisions, isLoading: decisionsLoading } =
    useEditDecisions(range)
  const { data: misses } = useEditMisses(range)
  if (decisionsLoading) return <SkeletonCard />
  const acceptRate = decisions?.accept_rate
  const total = decisions?.total ?? 0
  const accepted = decisions?.accepted ?? 0
  const lowSample = decisions?.low_sample ?? true

  if (acceptRate == null || total === 0) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader className="mb-3">
          <CardTitle>Edit Acceptance</CardTitle>
        </CardHeader>
        <EmptyState
          message="No edit decisions yet"
          detail="Enable OTEL to see acceptance data."
        />
      </Card>
    )
  }
  if (lowSample) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader className="mb-3">
          <CardTitle>Edit Acceptance</CardTitle>
        </CardHeader>
        <EmptyState
          message="Low sample"
          detail="Need at least 10 tool_decision events."
        />
      </Card>
    )
  }

  const acceptPct = Math.round(acceptRate * 100)
  const perTool = summariseByTool(decisions?.by_tool ?? [])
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
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Edit Acceptance</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              {accepted.toLocaleString()} of {total.toLocaleString()} accepted
            </p>
          </div>
          <div className="text-right">
            <p
              className={cn(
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
        </div>
      </CardHeader>

      <div className="space-y-2">
        {perTool.map((row) => {
          const acceptShare = row.total > 0 ? row.accepted / row.total : 0
          const rejectShare = row.total > 0 ? row.rejected / row.total : 0
          return (
            <div key={row.tool} className="space-y-1">
              <div className="flex items-baseline justify-between font-mono text-xs">
                <span className="text-foreground">{row.tool}</span>
                <span className="text-muted-foreground tabular-nums">
                  <span className={acceptRateTone(row.rate)}>
                    {Math.round(row.rate * 100)}%
                  </span>
                  <span className="ml-2 text-xs">
                    {row.accepted}/{row.total}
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
                className={cn(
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
    </Card>
  )
}
