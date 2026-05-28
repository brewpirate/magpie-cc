import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectModels } from '@/hooks/useQueries'
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'

/** One slice of the model-usage pie: a model name with its session count, effective token total, and cost for the selected range. */
interface ModelRow {
  model: string
  session_count: number
  effective_tokens: number
  cost_usd: number
}

/**
 * Maps model-family name patterns to stable brand colors so Opus/Sonnet/
 * Haiku keep the same hue across every chart, rather than getting an
 * arbitrary palette slot. First matching pattern wins.
 */
const MODEL_COLOR_HINT: Array<{ match: RegExp; color: string }> = [
  { match: /opus/i, color: 'var(--primary)' },
  { match: /sonnet/i, color: 'var(--color-status-green)' },
  { match: /haiku/i, color: 'var(--color-status-amber)' },
  { match: /unknown|null/i, color: 'var(--muted-foreground)' },
]

/** Palette cycled through for models that don't match any {@link MODEL_COLOR_HINT} family, so unknown models still get distinct, stable colors. */
const FALLBACK_PALETTE = [
  'var(--accent)',
  'var(--color-status-cyan)',
  'var(--color-status-orange)',
  'var(--secondary)',
]

/**
 * Resolves the chart color for a model: a family hint if the name matches
 * one, otherwise a palette entry chosen by index so adjacent slices stay
 * visually distinct.
 */
function modelColor(name: string, fallbackIndex: number): string {
  const hint = MODEL_COLOR_HINT.find((candidate) => candidate.match.test(name))
  return hint
    ? hint.color
    : FALLBACK_PALETTE[fallbackIndex % FALLBACK_PALETTE.length]
}

/**
 * Custom Recharts hover tooltip for the model-mix pie: shows the hovered
 * model's color swatch, name, share of the pie, and its token/cost totals.
 * Returns null when Recharts has no active slice.
 */
function PieTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: ModelRow & { color: string; share: number } }>
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <ChartTooltip>
      <div className="mb-1 flex items-center gap-2">
        <span className="size-2 rounded-sm" style={{ background: row.color }} />
        <span className="font-mono text-foreground">
          {shortModel(row.model)}
        </span>
      </div>
      <div className="space-y-0.5 font-mono text-[10px]">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Effective</span>
          <span className="text-foreground">
            {fmtTokens(row.effective_tokens)}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Sessions</span>
          <span className="text-foreground">{row.session_count}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Share</span>
          <span className="text-foreground">
            {(row.share * 100).toFixed(1)}%
          </span>
        </div>
        {row.cost_usd > 0 && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Cost</span>
            <span className="text-foreground">{fmtCost(row.cost_usd)}</span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/**
 * Model breakdown for a project as a donut + legend — mirrors the tokens
 * page `TokensByModel` card so the two read as one system.
 */
export function ProjectModelsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectModels(hash, range)
  if (isLoading) return <SkeletonCard />

  const models = (data?.models ?? []) as ModelRow[]
  const totalTokens = models.reduce(
    (sum, model) => sum + model.effective_tokens,
    0,
  )
  const visible = models
    .filter((model) => model.effective_tokens > 0)
    .map((model, index) => ({
      ...model,
      color: modelColor(model.model, index),
      share: totalTokens > 0 ? model.effective_tokens / totalTokens : 0,
    }))
    .sort((first, second) => second.effective_tokens - first.effective_tokens)
  const dominant = visible[0]

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Models</CardTitle>
            <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
              {visible.length} model{visible.length === 1 ? '' : 's'}
              {dominant && (
                <>
                  {' '}
                  · top:{' '}
                  <span className="text-foreground">
                    {shortModel(dominant.model)}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {fmtTokens(totalTokens)}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              effective tokens
            </p>
          </div>
        </div>
      </CardHeader>

      {visible.length === 0 ? (
        <EmptyState message="No model data" />
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          <div className="relative h-[140px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={visible}
                  dataKey="effective_tokens"
                  nameKey="model"
                  innerRadius={42}
                  outerRadius={62}
                  paddingAngle={2}
                  stroke="var(--card)"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {visible.map((row) => (
                    <Cell key={row.model} fill={row.color} />
                  ))}
                </Pie>
                <Tooltip content={<PieTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-bold font-mono text-base text-foreground tabular-nums leading-none">
                {visible.length}
              </span>
              <span className="font-mono text-[9px] text-muted-foreground uppercase tracking-wider">
                models
              </span>
            </div>
          </div>
          <div className="space-y-1.5">
            {visible.map((row) => (
              <div key={row.model} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-sm"
                      style={{ background: row.color }}
                    />
                    <span
                      className="truncate text-foreground"
                      title={row.model}
                    >
                      {shortModel(row.model)}
                    </span>
                  </div>
                  <span className="shrink-0 text-foreground tabular-nums">
                    {(row.share * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(row.share * 100).toFixed(1)}%`,
                      background: row.color,
                    }}
                  />
                </div>
                <div className="flex gap-x-3 font-mono text-[10px] text-muted-foreground">
                  <span>{fmtTokens(row.effective_tokens)} eff</span>
                  <span>{row.session_count} sessions</span>
                  {row.cost_usd > 0 && <span>{fmtCost(row.cost_usd)}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}
