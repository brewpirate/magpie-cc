import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensByModel } from '@/hooks/useQueries'
import type { TokensByModelRow, TokensQuery } from '@/lib/api'
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'

/** Maps a model-name pattern to a fixed brand color so the same model family always reads as the same color across renders and panels (opus = primary, sonnet = green, etc.); checked in order, first match wins. */
const MODEL_COLOR_HINT: Array<{ match: RegExp; color: string }> = [
  { match: /opus/i, color: 'var(--primary)' },
  { match: /sonnet/i, color: 'var(--color-status-green)' },
  { match: /haiku/i, color: 'var(--color-status-amber)' },
  { match: /unknown|null/i, color: 'var(--muted-foreground)' },
]

/** Colors handed out round-robin to models that don't match a known family in {@link MODEL_COLOR_HINT}, so every slice stays visually distinct. */
const FALLBACK_PALETTE = [
  'var(--accent)',
  'var(--color-status-cyan)',
  'var(--color-status-orange)',
  'var(--secondary)',
]

/** Picks the pie-slice color for a model: a stable family color from {@link MODEL_COLOR_HINT} when the name matches a known family (opus/sonnet/haiku), otherwise a rotating {@link FALLBACK_PALETTE} entry so unrecognised models still get distinct colors. */
function modelColor(name: string, fallbackIndex: number): string {
  const hint = MODEL_COLOR_HINT.find((candidate) => candidate.match.test(name))
  if (hint) return hint.color
  return FALLBACK_PALETTE[fallbackIndex % FALLBACK_PALETTE.length]
}

/** Normalises a model's spend to dollars per million effective tokens, the unit that lets you compare model efficiency regardless of how much each was used. */
function fmtCostPerMtok(
  costUsd: number | null,
  effectiveTokens: number,
): string {
  if (costUsd == null || effectiveTokens === 0) return '—'
  const micro = (costUsd / effectiveTokens) * 1_000_000
  return `$${micro.toFixed(2)}/Mtok`
}

/** Renders a model's output-token share as a "% out" label for the tooltip; high density means the model spent its budget generating rather than re-reading context. */
function fmtOutputDensity(density: number | null): string {
  if (density == null) return '—'
  return `${Math.round(density * 100)}% out`
}

/** Hover card for a slice of the per-model token pie: surfaces that model's tokens, cost, cost-per-Mtok and output density so an operator can compare which models are carrying the spend. */
function PieTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: TokensByModelRow & { color: string } }>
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
      <div className="space-y-0.5 font-mono text-xs">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Effective</span>
          <span className="text-foreground">
            {fmtTokens(row.effective_tokens)}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Raw</span>
          <span className="text-foreground">{fmtTokens(row.tokens)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Share</span>
          <span className="text-foreground">
            {(row.share * 100).toFixed(1)}%
          </span>
        </div>
        {row.cost_usd != null && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Cost</span>
            <span className="text-foreground">{fmtCost(row.cost_usd)}</span>
          </div>
        )}
        {row.avg_output_density != null && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Output density</span>
            <span className="text-foreground">
              {fmtOutputDensity(row.avg_output_density)}
            </span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/** Tokens-page panel grouping spend by model. Shows the operator which models dominated this range (commonly Opus vs Sonnet). */
export function TokensByModel({
  query,
}: {
  query: TokensQuery
}): React.ReactElement {
  const { data, isLoading, isError, error } = useTokensByModel(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="by model" />
  if (!data || data.models.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>By model</CardTitle>
        </CardHeader>
        <p className="py-2 text-muted-foreground text-xs">No data</p>
      </Card>
    )
  }
  const visible: Array<TokensByModelRow & { color: string }> = data.models
    .filter((row) => row.effective_tokens > 0 || row.share > 0)
    .map((row, index) => ({ ...row, color: modelColor(row.model, index) }))
  const totalEffective = visible.reduce(
    (sum, row) => sum + row.effective_tokens,
    0,
  )
  const totalCost = visible.reduce((sum, row) => sum + (row.cost_usd ?? 0), 0)
  const dominant = visible[0]
  return (
    <Card className="flex flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>By model</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              {visible.length} model{visible.length === 1 ? '' : 's'}
              {dominant && (
                <>
                  {' '}
                  · dominant:{' '}
                  <span className="text-foreground">
                    {shortModel(dominant.model)}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {fmtTokens(totalEffective)}
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              effective tokens
            </p>
          </div>
        </div>
      </CardHeader>

      {visible.length === 0 ? (
        <p className="py-2 text-muted-foreground text-xs">No tokens recorded</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[180px_1fr]">
          <div className="relative h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={visible}
                  dataKey="effective_tokens"
                  nameKey="model"
                  innerRadius={55}
                  outerRadius={80}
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
              <span className="font-bold font-mono text-foreground text-lg tabular-nums leading-none">
                {visible.length}
              </span>
              <span className="font-mono text-muted-foreground text-xs uppercase tracking-wider">
                models
              </span>
            </div>
          </div>

          <div className="space-y-2">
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
                    {(row.share * 100).toFixed(1)}%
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
                <div className="flex flex-wrap gap-x-3 gap-y-0 font-mono text-muted-foreground text-xs">
                  <span>{fmtTokens(row.effective_tokens)} eff</span>
                  <span>{fmtTokens(row.tokens)} raw</span>
                  {row.cost_usd != null && <span>{fmtCost(row.cost_usd)}</span>}
                  {row.cost_usd != null && row.effective_tokens > 0 && (
                    <span>
                      {fmtCostPerMtok(row.cost_usd, row.effective_tokens)}
                    </span>
                  )}
                  {row.avg_output_density != null && (
                    <span>{fmtOutputDensity(row.avg_output_density)}</span>
                  )}
                </div>
              </div>
            ))}
            {totalCost > 0 && (
              <div className="mt-2 flex items-baseline justify-between border-border border-t pt-2 font-mono text-xs">
                <span className="text-muted-foreground uppercase tracking-wider">
                  Total cost
                </span>
                <span className="text-foreground tabular-nums">
                  {fmtCost(totalCost)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
