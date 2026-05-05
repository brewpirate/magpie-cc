import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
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
      <ResponsiveContainer width="100%" height={100}>
        <BarChart data={daily} barSize={8}>
          <XAxis
            dataKey="date"
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
          />
          <ReTooltip
            contentStyle={{
              background: '#12121a',
              border: '1px solid #2a2a3d',
              borderRadius: 8,
              fontSize: 11,
            }}
          />
          <Bar dataKey="ok" stackId="a" fill="#10b981" />
          <Bar dataKey="unfinished" stackId="a" fill="#8888a0" />
          <Bar dataKey="truncated" stackId="a" fill="#f97316" />
          <Bar dataKey="rate_limited" stackId="a" fill="#f59e0b" />
          <Bar dataKey="errored" stackId="a" fill="#ef4444" />
        </BarChart>
      </ResponsiveContainer>
    </Card>
  )
}
