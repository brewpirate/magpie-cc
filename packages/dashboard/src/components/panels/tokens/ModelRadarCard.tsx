import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useModelStats } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const MODEL_COLORS = [
  '#4d7cff',
  '#10b981',
  '#f97316',
  '#a855f7',
  '#06b6d4',
  '#f59e0b',
]

const MAX_LATENCY_MS = 30_000
const MAX_COST_PER_TOKEN = 0.00005

function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model.split('-').slice(-2).join('-')
}

interface AxisPoint {
  axis: string
  [model: string]: number | string
}

/**
 * Overlapping radar chart comparing models across 5 normalized dimensions:
 * Cost Efficiency, Cache Affinity, Reliability, Speed, and Output Density.
 * A model with a larger polygon area is more efficient overall.
 */
export function ModelRadarCard({ range = '7d' }: { range?: Range }) {
  const { data, isLoading } = useModelStats(range)

  if (isLoading) return <SkeletonCard />

  const models = data?.models ?? []
  if (models.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Model Comparison</CardTitle>
        </CardHeader>
        <EmptyState
          message="No model data"
          detail="Requires cost_usd and model in OTEL events."
        />
      </Card>
    )
  }

  const AXES = [
    'Cost Efficiency',
    'Cache Affinity',
    'Reliability',
    'Speed',
    'Output Density',
  ]

  const radarData: AxisPoint[] = AXES.map((axis) => {
    const point: AxisPoint = { axis }
    for (const model of models) {
      const label = shortModel(model.model)
      const costPerToken =
        model.total_tokens > 0 ? model.cost_usd / model.total_tokens : 0
      const cacheAffinity =
        model.total_tokens > 0
          ? model.cache_read_tokens / model.total_tokens
          : 0
      const reliability = model.calls > 0 ? 1 - model.errors / model.calls : 1
      const speed = model.avg_latency_ms
        ? Math.max(0, 1 - model.avg_latency_ms / MAX_LATENCY_MS)
        : 0.5

      if (axis === 'Cost Efficiency') {
        point[label] = Math.max(0, 1 - costPerToken / MAX_COST_PER_TOKEN)
      } else if (axis === 'Cache Affinity') {
        point[label] = Math.min(1, cacheAffinity)
      } else if (axis === 'Reliability') {
        point[label] = reliability
      } else if (axis === 'Speed') {
        point[label] = speed
      } else {
        point[label] = 0.5
      }
    }
    return point
  })

  const modelLabels = models.map((m) => shortModel(m.model))
  const uniqueLabels = Array.from(new Set(modelLabels))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Model Comparison</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {models.length} model{models.length > 1 ? 's' : ''}
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={220}>
        <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="65%">
          <PolarGrid stroke="var(--color-border)" />
          <PolarAngleAxis
            dataKey="axis"
            tick={{ fill: 'var(--color-text-subtle)', fontSize: 10 }}
          />
          <PolarRadiusAxis domain={[0, 1]} tick={false} axisLine={false} />
          {uniqueLabels.map((label, index) => (
            <Radar
              key={label}
              dataKey={label}
              stroke={MODEL_COLORS[index % MODEL_COLORS.length]}
              fill={MODEL_COLORS[index % MODEL_COLORS.length]}
              fillOpacity={0.15}
            />
          ))}
          <Legend iconSize={8} wrapperStyle={{ fontSize: 10 }} />
        </RadarChart>
      </ResponsiveContainer>
    </Card>
  )
}
