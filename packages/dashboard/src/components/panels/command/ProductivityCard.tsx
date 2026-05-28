import type React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useProductivity } from '@/hooks/useQueries'
import type { StandardRange, ProductivityDailyRow } from '@/lib/schemas'

/** Local alias for the shared {@link StandardRange} preset union; lets this card refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. */
type Range = StandardRange

/** The exact OTEL metric names this card visualises; constraining to this union keeps the label/tone/stroke lookup tables exhaustive and tied to the real emitted metrics. */
type MetricKey =
  | 'claude_code.commit.count'
  | 'claude_code.pull_request.count'
  | 'claude_code.lines_of_code.count'

/** Short human label shown above each metric's sparkline, translating the verbose OTEL metric name into a word an operator reads at a glance. */
const METRIC_LABEL: Record<MetricKey, string> = {
  'claude_code.commit.count': 'Commits',
  'claude_code.pull_request.count': 'PRs',
  'claude_code.lines_of_code.count': 'Lines',
}

/** Headline-number text color per metric; paired with {@link SPARKLINE_STROKE} so each metric has one consistent color identity in the card. */
const METRIC_TONE: Record<MetricKey, string> = {
  'claude_code.commit.count': 'text-status-green',
  'claude_code.pull_request.count': 'text-primary',
  'claude_code.lines_of_code.count': 'text-foreground',
}

/** Sparkline line color per metric, kept in sync with {@link METRIC_TONE} so a metric's trend line reads as the same color as its headline number. */
// CSS custom-property stroke color per metric, so each metric's sparkline
// matches its headline label tone.
const SPARKLINE_STROKE: Record<MetricKey, string> = {
  'claude_code.commit.count': 'var(--color-status-green)',
  'claude_code.pull_request.count': 'var(--primary)',
  'claude_code.lines_of_code.count': 'var(--muted-foreground)',
}

/** Fixes the vertical order the three metrics render in, so the card's layout doesn't reshuffle based on whatever order the server happens to return rows. */
// Fixed top-to-bottom display order for the metrics in the card, so the layout
// stays stable regardless of the order rows arrive from the server.
const METRIC_ORDER: MetricKey[] = [
  'claude_code.commit.count',
  'claude_code.pull_request.count',
  'claude_code.lines_of_code.count',
]

/** Span in days of each preset window; each metric densifies its sparkline to this many points so the line always fills the selected window even when the server returns sparse days. */
// Number of days each preset range spans, used to size each metric's sparkline
// so the series always covers the full selected window.
const RANGE_DAYS: Record<Range, number> = {
  today: 1,
  '24h': 1,
  '7d': 7,
  '30d': 30,
}

/** Keeps the card's headline numbers from overflowing by collapsing five-figure-plus counts to a "k" form, while leaving smaller values fully spelled out so they stay precise. */
// Abbreviates large counts to a `k` suffix so headline metric values stay
// compact in the card; smaller values keep full thousands separators.
function formatNumber(value: number): string {
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`
  return value.toLocaleString()
}

/** Builds the day-bucket key used to align this card's densified series with the server's buckets; done in local time on purpose so a late-evening data point lands on the right calendar day rather than slipping a day via UTC. */
// Formats a date as a local-time `YYYY-MM-DD` key so the densified series
// aligns with the server's day buckets without UTC offset drift from `toISOString`.
function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Builds a continuous per-day series for one metric, filling days with no data
 * as zero so each sparkline spans the full selected range and trends stay
 * comparable across metrics rather than collapsing on sparse days.
 */
function densifySeries(
  rows: ProductivityDailyRow[],
  metric: MetricKey,
  days: number,
): Array<{ date: string; value: number }> {
  const byDate = new Map<string, number>()
  for (const row of rows) {
    if (row.metric_name === metric) byDate.set(row.date, row.total)
  }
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
 * Command-page card showing tokens-per-hour productivity over the
 * range, bucketed by day. Useful for spotting trend changes (skipped
 * day, anomalously high day) without scanning the full timeline.
 */
export function ProductivityCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data: response, isLoading } = useProductivity(range)
  if (isLoading) return <SkeletonCard />
  const totals = response?.totals ?? {}
  const rows = response?.daily ?? []
  const commits = totals['claude_code.commit.count'] ?? 0
  const pullRequests = totals['claude_code.pull_request.count'] ?? 0
  const lines = totals['claude_code.lines_of_code.count'] ?? 0
  const linesPerCommit = commits > 0 ? Math.round(lines / commits) : null
  const allZero = commits === 0 && pullRequests === 0 && lines === 0
  if (allZero) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader className="mb-3">
          <CardTitle>Productivity</CardTitle>
        </CardHeader>
        <EmptyState
          message="No productivity data"
          detail="Enable OTEL to track commits and PRs."
        />
      </Card>
    )
  }
  const days = RANGE_DAYS[range]
  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Productivity</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              {commits} commits · {pullRequests} PRs
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {formatNumber(lines)}
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              lines of code
            </p>
          </div>
        </div>
      </CardHeader>
      <div className="space-y-3">
        {METRIC_ORDER.map((metric) => {
          const value = totals[metric] ?? 0
          const label = METRIC_LABEL[metric]
          const series = densifySeries(rows, metric, days)
          const maxValue = series.reduce(
            (max, point) => Math.max(max, point.value),
            0,
          )
          return (
            <div
              key={metric}
              className="grid grid-cols-[minmax(0,4.5rem)_1fr_auto] items-center gap-3"
            >
              <span className="kicker">{label}</span>
              <div className="h-6 min-w-0">
                {maxValue > 0 && (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={series}
                      margin={{ top: 2, right: 0, bottom: 2, left: 0 }}
                    >
                      <Line
                        type="monotone"
                        dataKey="value"
                        stroke={SPARKLINE_STROKE[metric]}
                        strokeWidth={1.5}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
              <span
                className={`w-16 text-right font-mono font-semibold text-lg tabular-nums ${METRIC_TONE[metric]}`}
              >
                {formatNumber(value)}
              </span>
            </div>
          )
        })}
      </div>
      {linesPerCommit != null && (
        <div className="mt-auto border-border border-t pt-3">
          <div className="flex items-baseline justify-between font-mono text-xs">
            <span className="text-muted-foreground uppercase tracking-wider">
              avg lines / commit
            </span>
            <span className="text-foreground tabular-nums">
              {linesPerCommit.toLocaleString()}
            </span>
          </div>
        </div>
      )}
    </Card>
  )
}
