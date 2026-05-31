import type React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import { useProductivity } from '@/hooks/useQueries'
import type {
  ProductivityDailyRow,
  ProductivityResponse,
  StandardRange,
} from '@/lib/schemas'

/** Local alias for the shared {@link StandardRange} preset union; lets this card refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. */
type Range = StandardRange

/**
 * The exact OTEL metric names this card visualises; constraining to
 * this union keeps the label/tone/stroke lookup tables exhaustive and
 * tied to the real emitted metrics.
 */
type MetricKey =
  | 'claude_code.commit.count'
  | 'claude_code.pull_request.count'
  | 'claude_code.lines_of_code.count'

/**
 * Short human label shown above each metric's sparkline, translating
 * the verbose OTEL metric name into a word an operator reads at a
 * glance.
 */
const METRIC_LABEL: Record<MetricKey, string> = {
  'claude_code.commit.count': 'Commits',
  'claude_code.pull_request.count': 'PRs',
  'claude_code.lines_of_code.count': 'Lines',
}

/**
 * Headline-number text color per metric; paired with
 * {@link SPARKLINE_STROKE} so each metric has one consistent color
 * identity in the card.
 */
const METRIC_TONE: Record<MetricKey, string> = {
  'claude_code.commit.count': 'text-status-green',
  'claude_code.pull_request.count': 'text-primary',
  'claude_code.lines_of_code.count': 'text-foreground',
}

/**
 * CSS custom-property stroke color per metric, kept in sync with
 * {@link METRIC_TONE} so each metric's sparkline reads as the same
 * color as its headline number.
 */
const SPARKLINE_STROKE: Record<MetricKey, string> = {
  'claude_code.commit.count': 'var(--color-status-green)',
  'claude_code.pull_request.count': 'var(--primary)',
  'claude_code.lines_of_code.count': 'var(--muted-foreground)',
}

/**
 * Fixed top-to-bottom display order for the metrics in the card, so
 * the layout stays stable regardless of the order rows arrive from
 * the server.
 */
const METRIC_ORDER: MetricKey[] = [
  'claude_code.commit.count',
  'claude_code.pull_request.count',
  'claude_code.lines_of_code.count',
]

/**
 * Span in days of each preset window; each metric densifies its
 * sparkline to this many points so the line always fills the selected
 * window even when the server returns sparse days.
 */
const RANGE_DAYS: Record<Range, number> = {
  today: 1,
  '24h': 1,
  '7d': 7,
  '30d': 30,
}

/**
 * Abbreviates large counts to a `k` suffix so headline metric values
 * stay compact in the card; smaller values keep full thousands
 * separators.
 */
function formatNumber(value: number): string {
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`
  return value.toLocaleString()
}

/**
 * Formats a date as a local-time `YYYY-MM-DD` key so the densified
 * series aligns with the server's day buckets without UTC offset
 * drift from `toISOString`.
 */
function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Builds a continuous per-day series for one metric, filling days
 * with no data as zero so each sparkline spans the full selected
 * range and trends stay comparable across metrics rather than
 * collapsing on sparse days.
 */
function densifySeries(
  rows: ProductivityDailyRow[],
  metric: MetricKey,
  days: number,
): Array<{ date: string; value: number }> {
  const valueByDate = new Map<string, number>()
  for (const dailyRow of rows) {
    if (dailyRow.metric_name === metric)
      valueByDate.set(dailyRow.date, dailyRow.total)
  }
  const series: Array<{ date: string; value: number }> = []
  const now = new Date()
  for (let dayOffset = days - 1; dayOffset >= 0; dayOffset--) {
    const date = new Date(now)
    date.setDate(now.getDate() - dayOffset)
    const key = isoDay(date)
    series.push({ date: key, value: valueByDate.get(key) ?? 0 })
  }
  return series
}

/**
 * Headline `lines of code` block rendered in {@link MagpieCard}'s
 * actions slot. Sits at the right of the card header so the
 * operator's eye lands on the volume first; the smaller "lines of
 * code" label underneath disambiguates what the number measures.
 */
function LinesActions({ lines }: { lines: number }): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {formatNumber(lines)}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        lines of code
      </p>
    </div>
  )
}

/**
 * Body of the loaded card: three per-metric sparkline rows + optional
 * "avg lines / commit" footer. Extracted so the
 * {@link MagpieQueryCard} render-prop has a clean call site and the
 * body's `response` data is non-null by the contract of the lifecycle
 * wrapper.
 */
function ProductivityBody({
  response,
  range,
}: {
  response: ProductivityResponse
  range: Range
}): React.ReactElement {
  const totals = response.totals ?? {}
  const rows = response.daily ?? []
  const commits = totals['claude_code.commit.count'] ?? 0
  const pullRequests = totals['claude_code.pull_request.count'] ?? 0
  const lines = totals['claude_code.lines_of_code.count'] ?? 0
  const linesPerCommit = commits > 0 ? Math.round(lines / commits) : null
  const allZero = commits === 0 && pullRequests === 0 && lines === 0
  if (allZero) {
    return (
      <EmptyState
        message="No productivity data"
        detail="Enable OTEL to track commits and PRs."
      />
    )
  }
  const days = RANGE_DAYS[range]
  return (
    <>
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
    </>
  )
}

/**
 * Command-page card showing commits, PRs, and lines-of-code volume
 * over the range, with sparklines per metric. Useful for spotting
 * trend changes (skipped day, anomalously high day) without scanning
 * the full timeline.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns the
 * chrome (title + data-derived subtitle/actions + grid span), and
 * {@link MagpieQueryCard} owns the lifecycle. The headline lines-of-
 * code block + commits/PRs subtitle render only when totals are
 * non-zero; otherwise the body's EmptyState carries the message.
 */
export function ProductivityCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). The `id` flows
  // through as a required prop because MagpieCardGrid identifies
  // children by `child.props.id`.
  const { id, ...gridProps } = props
  // Active window from page context (uniform card-library signature,
  // #338 Slice 1) — the card always renders inside a <PageProvider>.
  const { range } = usePageContext()
  const query = useProductivity(range)
  const { data: response } = query

  // Pre-compute the chrome figures so the subtitle and actions slot
  // share the same source of truth. `null` when the data is empty
  // (covers both undefined-data and all-zero cases) — the body's
  // EmptyState then carries the explanation without competing
  // chrome.
  const totals = response?.totals ?? {}
  const commits = totals['claude_code.commit.count'] ?? 0
  const pullRequests = totals['claude_code.pull_request.count'] ?? 0
  const lines = totals['claude_code.lines_of_code.count'] ?? 0
  const hasMeaningfulData =
    response !== undefined && (commits > 0 || pullRequests > 0 || lines > 0)

  const subtitle = hasMeaningfulData
    ? `${commits} commits · ${pullRequests} PRs`
    : undefined
  const actions = hasMeaningfulData ? <LinesActions lines={lines} /> : null

  return (
    <MagpieCard
      id={id}
      title="Productivity"
      subtitle={subtitle}
      actions={actions}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="productivity">
        {(loaded: ProductivityResponse): React.ReactElement => (
          <ProductivityBody response={loaded} range={range} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
