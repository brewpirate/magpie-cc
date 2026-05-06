import { Bar, BarChart, XAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { OUTCOME_CHART_CONFIG } from '@/lib/chartConfigs'
import { useProjectTimeline } from '@/hooks/useQueries'

/**
 * Stacked bar chart of daily session outcomes for a single project. Mirrors
 * the activity page ChartsStrip but filtered by project cwd.
 */
export function ProjectTimeline({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectTimeline(hash, range)

  if (isLoading) return <SkeletonCard />

  const daily = data?.daily ?? []

  if (daily.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Session Outcomes</CardTitle>
        </CardHeader>
        <p className="py-6 text-center text-muted-foreground text-xs">
          No sessions in this range
        </p>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Session Outcomes</CardTitle>
      </CardHeader>
      <div style={{ height: 100 }}>
        <ChartContainer config={OUTCOME_CHART_CONFIG} className="h-full w-full">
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
    </Card>
  )
}
