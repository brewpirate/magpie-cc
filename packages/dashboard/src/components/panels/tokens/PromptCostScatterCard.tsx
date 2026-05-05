import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { usePromptCost } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

const MODEL_COLORS = [
  '#4d7cff',
  '#10b981',
  '#f97316',
  '#a855f7',
  '#06b6d4',
  '#f59e0b',
]

interface ScatterPoint {
  total_prompt_length: number
  total_cost: number
  session_id: string
}

function TooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: ScatterPoint; name: string }>
}) {
  if (!(active && payload?.length)) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <div className="rounded border border-border bg-surface p-2 font-mono text-xs">
      <p className="text-text-subtle">{point.session_id.slice(0, 8)}</p>
      <p className="text-text">
        {(point.total_prompt_length / 1000).toFixed(1)}K chars
      </p>
      <p className="text-text">${point.total_cost.toFixed(4)}</p>
    </div>
  )
}

function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model.split('-').slice(-2).join('-')
}

/**
 * Scatter plot of per-session prompt length (x) vs total cost (y), coloured by
 * model. Sessions in the lower-right corner have long prompts but low cost —
 * the cache is working. Upper-left sessions are expensive relative to prompt
 * size — likely a cache miss on an expensive model.
 */
export function PromptCostScatterCard({ query }: { query: TokensQuery }) {
  const range = 'range' in query ? query.range : '7d'
  const { data, isLoading } = usePromptCost(range)

  if (isLoading) return <SkeletonCard />

  const allPoints = data?.points ?? []
  if (allPoints.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Prompt Length vs Cost</CardTitle>
        </CardHeader>
        <EmptyState
          message="No data"
          detail="Requires prompt_length in OTEL events."
        />
      </Card>
    )
  }

  const models = Array.from(new Set(allPoints.map((p) => p.model)))
  const byModel = new Map<string, ScatterPoint[]>()
  for (const point of allPoints) {
    const arr = byModel.get(point.model) ?? []
    arr.push(point)
    byModel.set(point.model, arr)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Prompt Length vs Cost</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {allPoints.length.toLocaleString()} sessions
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={200}>
        <ScatterChart>
          <CartesianGrid stroke="#2a2a3d" strokeDasharray="3 3" />
          <XAxis
            dataKey="total_prompt_length"
            type="number"
            name="Prompt length"
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}K`}
          />
          <YAxis
            dataKey="total_cost"
            type="number"
            name="Cost"
            tick={{ fontSize: 10, fill: '#5a5a70' }}
            axisLine={false}
            tickLine={false}
            width={40}
            tickFormatter={(v: number) => `$${v.toFixed(3)}`}
          />
          <ReTooltip content={<TooltipContent />} />
          {models.map((model, index) => (
            <Scatter
              key={model}
              name={shortModel(model)}
              data={byModel.get(model) ?? []}
              fill={MODEL_COLORS[index % MODEL_COLORS.length]}
              opacity={0.7}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
      <div className="mt-1 flex flex-wrap gap-3 px-2 pb-2">
        {models.map((model, index) => (
          <div key={model} className="flex items-center gap-1 text-xs">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ background: MODEL_COLORS[index % MODEL_COLORS.length] }}
            />
            <span className="font-mono text-text-subtle">
              {shortModel(model)}
            </span>
          </div>
        ))}
      </div>
    </Card>
  )
}
