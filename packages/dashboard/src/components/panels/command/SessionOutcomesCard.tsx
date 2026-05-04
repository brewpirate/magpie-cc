import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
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
        <ResponsiveContainer width="100%" height={140}>
          <BarChart data={data.daily} barSize={10}>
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
      )}
    </Card>
  )
}
