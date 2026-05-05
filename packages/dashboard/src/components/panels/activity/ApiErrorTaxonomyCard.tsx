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
import { useApiErrorsByCode } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const STATUS_COLORS: Record<string, string> = {
  '429': '#f59e0b',
  '500': '#ef4444',
  '503': '#f97316',
  '529': '#e11d48',
  unknown: '#8888a0',
}

const DEFAULT_COLOR = '#4d7cff'

function colorForCode(code: string): string {
  return STATUS_COLORS[code] ?? DEFAULT_COLOR
}

/**
 * Stacked bar chart showing daily API error counts broken down by HTTP status
 * code. Differentiates rate-limit errors (429) from server errors (5xx).
 */
export function ApiErrorTaxonomyCard({ range }: { range: Range }) {
  const { data, isLoading } = useApiErrorsByCode(range)

  if (isLoading) return <SkeletonCard />

  const rows = data?.rows ?? []
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>API Error Taxonomy</CardTitle>
        </CardHeader>
        <EmptyState message="No API errors" detail="No errors recorded." />
      </Card>
    )
  }

  const statusCodes = Array.from(new Set(rows.map((r) => r.status_code)))
  const byDate = new Map<string, Record<string, number>>()
  for (const row of rows) {
    let entry = byDate.get(row.date)
    if (entry === undefined) {
      entry = {}
      byDate.set(row.date, entry)
    }
    entry[row.status_code] = (entry[row.status_code] ?? 0) + row.count
  }
  const chartData = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => ({ date: date.slice(5), ...counts }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>API Error Taxonomy</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {rows.reduce((sum, r) => sum + r.count, 0).toLocaleString()} total
          errors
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
            width={28}
          />
          <ReTooltip
            contentStyle={{
              background: '#12121a',
              border: '1px solid #2a2a3d',
              borderRadius: 8,
              fontSize: 11,
            }}
          />
          <Legend iconSize={8} wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
          {statusCodes.map((code) => (
            <Bar
              key={code}
              dataKey={code}
              stackId="errors"
              fill={colorForCode(code)}
              name={`HTTP ${code}`}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </Card>
  )
}
