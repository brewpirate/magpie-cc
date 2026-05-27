import type React from 'react'
import type { StandardRange } from '@/lib/schemas'
import { Bar, BarChart, XAxis } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useSessionOutcomes } from '@/hooks/useQueries'
import { OUTCOME_CHART_CONFIG } from '@/lib/chartConfigs'

/**
 * Stacked bar chart showing session outcome trends with totals summary for the selected range.
 */
export function ChartsStrip({
  range,
}: {
  range: StandardRange
}): React.ReactElement {
  const { data, isLoading } = useSessionOutcomes(range)

  if (isLoading) return <SkeletonCard />

  const daily = data?.daily ?? []
  const totals = daily.reduce(
    (accumulator, day) => ({
      ok: accumulator.ok + day.ok,
      errored: accumulator.errored + day.errored,
      truncated: accumulator.truncated + day.truncated,
      rate_limited: accumulator.rate_limited + day.rate_limited,
      unfinished: accumulator.unfinished + day.unfinished,
    }),
    { ok: 0, errored: 0, truncated: 0, rate_limited: 0, unfinished: 0 },
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Session Outcomes</CardTitle>
        <div className="mt-2 flex flex-wrap gap-4">
          {(
            [
              ['ok', totals.ok, 'var(--color-status-green)'],
              ['truncated', totals.truncated, 'var(--color-status-orange)'],
              [
                'rate-limited',
                totals.rate_limited,
                'var(--color-status-amber)',
              ],
              ['errored', totals.errored, 'var(--color-status-red)'],
            ] as [string, number, string][]
          ).map(([label, value, color]) => (
            <div key={label} className="flex flex-col">
              <span className="text-muted-foreground text-xs">{label}</span>
              <span className="font-bold font-mono text-sm" style={{ color }}>
                {value}
              </span>
            </div>
          ))}
        </div>
      </CardHeader>
      {daily.length > 0 && (
        <div style={{ height: 100 }}>
          <ChartContainer
            config={OUTCOME_CHART_CONFIG}
            className="h-full w-full"
          >
            <BarChart data={daily} barSize={8}>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="ok" stackId="a" fill="var(--color-ok)" />
              <Bar
                dataKey="unfinished"
                stackId="a"
                fill="var(--color-unfinished)"
              />
              <Bar
                dataKey="truncated"
                stackId="a"
                fill="var(--color-truncated)"
              />
              <Bar
                dataKey="rate_limited"
                stackId="a"
                fill="var(--color-rate_limited)"
              />
              <Bar dataKey="errored" stackId="a" fill="var(--color-errored)" />
            </BarChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
