import { Bar, BarChart, XAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { OUTCOME_CHART_CONFIG, OUTCOME_LEGEND_COLORS } from '@/lib/chartConfigs'
import { useCostByOutcome } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Stacked bar chart and legend showing cost (USD) broken down by session outcome.
 */
export function CostByOutcomeCard({ range }: { range: Range }) {
  const { data, isLoading } = useCostByOutcome(range)
  if (isLoading) return <SkeletonCard />
  const daily = data?.daily ?? []
  const totalCost =
    data?.by_outcome.reduce((sum, bucket) => sum + bucket.total_cost, 0) ?? 0
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Cost by Outcome</CardTitle>
      </CardHeader>
      {daily.length === 0 ? (
        <EmptyState
          message="No cost data"
          detail="Sessions with cost_usd needed."
        />
      ) : (
        <>
          <div style={{ height: 120 }}>
            <ChartContainer
              config={OUTCOME_CHART_CONFIG}
              className="h-full w-full"
            >
              <BarChart data={daily} barSize={10}>
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(value, name) => [
                        `$${(typeof value === 'number' ? value : 0).toFixed(4)}`,
                        name,
                      ]}
                    />
                  }
                />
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
                <Bar
                  dataKey="errored"
                  stackId="a"
                  fill="var(--color-errored)"
                />
              </BarChart>
            </ChartContainer>
          </div>
          <div className="mt-2 space-y-1">
            {(data?.by_outcome ?? [])
              .filter((bucket) => bucket.total_cost > 0)
              .sort((a, b) => b.total_cost - a.total_cost)
              .map((bucket) => (
                <div
                  key={bucket.outcome}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-sm"
                      style={{
                        background:
                          OUTCOME_LEGEND_COLORS[bucket.outcome] ??
                          'var(--muted-foreground)',
                      }}
                    />
                    <span className="font-mono text-muted-foreground">
                      {bucket.outcome}
                    </span>
                    <span className="text-muted-foreground">
                      ({bucket.session_count})
                    </span>
                  </span>
                  <span className="font-mono text-foreground">
                    ${bucket.total_cost.toFixed(3)}
                  </span>
                </div>
              ))}
            <div className="mt-1 flex justify-between border-border border-t pt-1 font-mono text-xs">
              <span className="text-muted-foreground">total</span>
              <span className="text-foreground">${totalCost.toFixed(3)}</span>
            </div>
          </div>
        </>
      )}
    </Card>
  )
}
