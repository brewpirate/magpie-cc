import type React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useProductivity } from '@/hooks/useQueries'
import type { ProductivityDailyRow } from '@/lib/schemas'

type Range = 'today' | '24h' | '7d' | '30d'

type MetricKey =
  | 'claude_code.commit.count'
  | 'claude_code.pull_request.count'
  | 'claude_code.lines_of_code.count'

const METRIC_LABEL: Record<MetricKey, string> = {
  'claude_code.commit.count': 'Commits',
  'claude_code.pull_request.count': 'PRs',
  'claude_code.lines_of_code.count': 'Lines',
}

const METRIC_TONE: Record<MetricKey, string> = {
  'claude_code.commit.count': 'text-status-green',
  'claude_code.pull_request.count': 'text-primary',
  'claude_code.lines_of_code.count': 'text-foreground',
}

const SPARKLINE_STROKE: Record<MetricKey, string> = {
  'claude_code.commit.count': 'var(--color-status-green)',
  'claude_code.pull_request.count': 'var(--primary)',
  'claude_code.lines_of_code.count': 'var(--muted-foreground)',
}

const METRIC_ORDER: MetricKey[] = [
  'claude_code.commit.count',
  'claude_code.pull_request.count',
  'claude_code.lines_of_code.count',
]

const RANGE_DAYS: Record<Range, number> = {
  today: 1,
  '24h': 1,
  '7d': 7,
  '30d': 30,
}

function formatNumber(value: number): string {
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`
  return value.toLocaleString()
}

function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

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
