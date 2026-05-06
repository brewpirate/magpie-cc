import { Bar, BarChart, XAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { OUTCOME_CHART_CONFIG } from '@/lib/chartConfigs'
import { useSessionOutcomes } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Stacked bar chart of daily session outcomes (ok, truncated, errored, etc.).
 */
export function SessionOutcomesCard({ range }: { range: Range }) {
  const { data, isLoading } = useSessionOutcomes(range)
  if (isLoading) return <SkeletonCard />
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Session Outcomes</CardTitle>
      </CardHeader>
      {!data || data.daily.length === 0 ? (
        <EmptyState
          message="No sessions"
          detail="Run Claude Code to see outcomes."
        />
      ) : (
        <div style={{ height: 140 }}>
          <ChartContainer
            config={OUTCOME_CHART_CONFIG}
            className="h-full w-full"
          >
            <BarChart data={data.daily} barSize={10}>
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
