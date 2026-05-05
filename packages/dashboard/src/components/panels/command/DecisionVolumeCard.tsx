import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useDecisionVolume } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Dual-line chart of HITL decisions created vs answered per day.
 * A widening gap between lines signals a human-in-the-loop bottleneck —
 * decisions are accumulating faster than they're being answered.
 */
export function DecisionVolumeCard({ range }: { range: Range }) {
  const { data, isLoading } = useDecisionVolume(range)

  if (isLoading) return <SkeletonCard />

  const rows = data?.rows ?? []
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Decision Volume</CardTitle>
        </CardHeader>
        <EmptyState
          message="No decisions"
          detail="No decisions recorded in this range."
        />
      </Card>
    )
  }

  const chartData = rows.map((r) => ({ ...r, date: r.date.slice(5) }))
  const totalCreated = rows.reduce((sum, r) => sum + r.created, 0)
  const totalAnswered = rows.reduce((sum, r) => sum + r.answered, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Decision Volume</CardTitle>
        <div className="flex gap-3 font-mono text-xs">
          <span style={{ color: '#4d7cff' }}>{totalCreated} created</span>
          <span style={{ color: '#10b981' }}>{totalAnswered} answered</span>
        </div>
      </CardHeader>
      <ResponsiveContainer width="100%" height={120}>
        <LineChart data={chartData}>
          <CartesianGrid
            stroke="#2a2a3d"
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
            width={24}
          />
          <ReTooltip
            contentStyle={{
              background: '#12121a',
              border: '1px solid #2a2a3d',
              borderRadius: 8,
              fontSize: 11,
            }}
          />
          <Line
            type="monotone"
            dataKey="created"
            stroke="#4d7cff"
            dot={false}
            strokeWidth={2}
          />
          <Line
            type="monotone"
            dataKey="answered"
            stroke="#10b981"
            dot={false}
            strokeWidth={2}
          />
        </LineChart>
      </ResponsiveContainer>
    </Card>
  )
}
