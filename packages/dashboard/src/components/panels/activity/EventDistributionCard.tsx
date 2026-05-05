import {
  Bar,
  BarChart,
  Legend,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useEventDistribution } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const EVENT_COLORS: Record<string, string> = {
  tool_result: '#4d7cff',
  api_request: '#10b981',
  api_error: '#ef4444',
  compaction: '#f97316',
  hook_execution_start: '#a855f7',
  tool_decision: '#f59e0b',
}

const DEFAULT_EVENT_COLOR = '#8888a0'
const TOP_EVENTS_LIMIT = 8

function colorForEvent(name: string): string {
  return EVENT_COLORS[name] ?? DEFAULT_EVENT_COLOR
}

/**
 * Stacked bar chart showing the daily breakdown of OTEL event types.
 * Ratio of api_error to api_request trending up indicates model instability;
 * compaction spikes indicate long sessions consuming full context.
 */
export function EventDistributionCard({ range }: { range: Range }) {
  const { data, isLoading } = useEventDistribution(range)

  if (isLoading) return <SkeletonCard />

  const rows = data?.rows ?? []
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Event Distribution</CardTitle>
        </CardHeader>
        <EmptyState
          message="No event data"
          detail="Run Claude Code to generate events."
        />
      </Card>
    )
  }

  const totals = new Map<string, number>()
  for (const row of rows) {
    totals.set(row.event_name, (totals.get(row.event_name) ?? 0) + row.count)
  }
  const topEvents = Array.from(totals.entries())
    .sort(([, a], [, b]) => b - a)
    .slice(0, TOP_EVENTS_LIMIT)
    .map(([name]) => name)

  const byDate = new Map<string, Record<string, number>>()
  for (const row of rows) {
    if (!topEvents.includes(row.event_name)) continue
    let entry = byDate.get(row.date)
    if (entry === undefined) {
      entry = {}
      byDate.set(row.date, entry)
    }
    entry[row.event_name] = row.count
  }
  const chartData = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => ({ date: date.slice(5), ...counts }))

  const totalEvents = Array.from(totals.values()).reduce(
    (sum, count) => sum + count,
    0,
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Event Distribution</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {totalEvents.toLocaleString()} events
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={160}>
        <BarChart data={chartData} barSize={6}>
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
            width={32}
          />
          <ReTooltip
            contentStyle={{
              background: '#12121a',
              border: '1px solid #2a2a3d',
              borderRadius: 8,
              fontSize: 11,
            }}
          />
          <Legend iconSize={8} wrapperStyle={{ fontSize: 10, paddingTop: 4 }} />
          {topEvents.map((eventName) => (
            <Bar
              key={eventName}
              dataKey={eventName}
              stackId="events"
              fill={colorForEvent(eventName)}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </Card>
  )
}
