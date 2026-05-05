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
import { useModelMix } from '@/hooks/useQueries'

const MODEL_COLORS = [
  '#4d7cff',
  '#10b981',
  '#f97316',
  '#f59e0b',
  '#a855f7',
  '#06b6d4',
  '#e11d48',
]

type Range = 'today' | '24h' | '7d' | '30d'

function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model.split('-').slice(-1)[0] ?? model
}

/**
 * Stacked bar chart of daily model cost share over time.
 * A spike in a model's color reveals when usage shifted — e.g., when Opus
 * usage increased or when a model swap was deployed.
 */
export function ModelMixCard({ range = '7d' }: { range?: Range }) {
  const { data, isLoading } = useModelMix(range)

  if (isLoading) return <SkeletonCard />

  const rows = data?.rows ?? []
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Model Mix</CardTitle>
        </CardHeader>
        <EmptyState
          message="No model cost data"
          detail="Requires cost_usd in OTEL events."
        />
      </Card>
    )
  }

  const models = Array.from(new Set(rows.map((r) => r.model)))
  const byDate = new Map<string, Record<string, number>>()
  for (const row of rows) {
    let entry = byDate.get(row.date)
    if (entry === undefined) {
      entry = {}
      byDate.set(row.date, entry)
    }
    entry[row.model] = row.cost_usd
  }
  const chartData = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, costs]) => ({ date: date.slice(5), ...costs }))

  const totalCost = rows.reduce((sum, r) => sum + r.cost_usd, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Model Mix</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          ${totalCost.toFixed(4)} total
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
            width={40}
            tickFormatter={(v: number) => `$${v.toFixed(2)}`}
          />
          <ReTooltip
            contentStyle={{
              background: '#12121a',
              border: '1px solid #2a2a3d',
              borderRadius: 8,
              fontSize: 11,
            }}
            formatter={(value, name) => [
              typeof value === 'number'
                ? `$${value.toFixed(4)}`
                : String(value),
              shortModel(String(name)),
            ]}
          />
          <Legend
            formatter={(value: string) => shortModel(value)}
            iconSize={8}
            wrapperStyle={{ fontSize: 10, paddingTop: 4 }}
          />
          {models.map((model, index) => (
            <Bar
              key={model}
              dataKey={model}
              stackId="models"
              fill={MODEL_COLORS[index % MODEL_COLORS.length]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </Card>
  )
}
