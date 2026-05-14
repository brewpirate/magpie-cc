import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useSessionOutcomes } from '@/hooks/useQueries'
import { OUTCOME_LEGEND_COLORS } from '@/lib/chartConfigs'

type Range = 'today' | '24h' | '7d' | '30d'

interface DailyRow {
  date: string
  ok: number
  unfinished: number
  truncated: number
  rate_limited: number
  errored: number
  total?: number
}

const OUTCOME_ORDER = [
  'ok',
  'unfinished',
  'truncated',
  'rate_limited',
  'errored',
] as const satisfies ReadonlyArray<keyof Omit<DailyRow, 'date' | 'total'>>

const OUTCOME_LABEL: Record<(typeof OUTCOME_ORDER)[number], string> = {
  ok: 'OK',
  unfinished: 'Unfinished',
  truncated: 'Truncated',
  rate_limited: 'Rate limited',
  errored: 'Errored',
}

function successTone(rate: number): string {
  if (rate >= 0.9) return 'text-status-green'
  if (rate >= 0.7) return 'text-foreground'
  if (rate >= 0.5) return 'text-status-amber'
  return 'text-status-red'
}

function formatShortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  return date.toLocaleDateString(undefined, { month: 'short', day: '2-digit' })
}

function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number; dataKey?: string }>
  label?: string
}) {
  if (!(active && payload) || payload.length === 0) return null
  const total = payload.reduce((sum, p) => sum + (p.value ?? 0), 0)
  return (
    <div className="rounded-md border border-border bg-popover px-2 py-1.5 text-xs shadow-md">
      <p className="mb-1 font-mono text-[10px] text-muted-foreground">
        {label}
      </p>
      <div className="space-y-0.5">
        {payload
          .filter((p) => (p.value ?? 0) > 0)
          .map((p) => (
            <div
              key={p.dataKey ?? p.name}
              className="flex items-center gap-2 font-mono"
            >
              <span
                className="size-1.5 rounded-sm"
                style={{
                  background:
                    OUTCOME_LEGEND_COLORS[p.dataKey ?? ''] ??
                    'var(--muted-foreground)',
                }}
              />
              <span className="text-muted-foreground">{p.dataKey}</span>
              <span className="ml-auto text-foreground">{p.value}</span>
            </div>
          ))}
        {total > 0 && (
          <div className="mt-1 flex border-border border-t pt-1 font-mono text-muted-foreground">
            <span>total</span>
            <span className="ml-auto text-foreground">{total}</span>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Stacked bar chart of daily session outcomes with success-rate summary
 * and an inline legend keyed by outcome.
 */
export function SessionOutcomesCard({ range }: { range: Range }) {
  const { data, isLoading } = useSessionOutcomes(range)
  if (isLoading) return <SkeletonCard />
  const daily = (data?.daily ?? []) as DailyRow[]
  const totals = OUTCOME_ORDER.reduce(
    (acc, key) => {
      acc[key] = daily.reduce((sum, row) => sum + (row[key] ?? 0), 0)
      return acc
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
                ? `${totalSessions} sessions · success rate ${(successRate * 100).toFixed(0)}%`
                : 'no sessions in range'}
            </p>
          </div>
          {hasData && (
            <div className="text-right">
              <p
                className={cn(
                  'font-bold font-mono text-3xl leading-none tabular-nums',
                  successTone(successRate),
                )}
              >
                {Math.round(successRate * 100)}
                <span className="text-muted-foreground text-xl">%</span>
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {totals.ok} ok / {totalSessions}
              </p>
            </div>
          )}
        </div>
      </CardHeader>
      {!hasData ? (
        <EmptyState
          message="No sessions"
          detail="Run Claude Code to see outcomes."
        />
      ) : (
        <>
          <div className="min-h-[140px] flex-1">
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
                  <span className="ml-auto text-foreground">{value}</span>
                  <span className="w-9 text-right text-muted-foreground">
                    {share.toFixed(0)}%
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </Card>
  )
}
