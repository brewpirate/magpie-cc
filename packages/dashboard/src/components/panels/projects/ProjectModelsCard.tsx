import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { useProjectModels } from '@/hooks/useQueries'
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'
import type { ProjectModelsResponse } from '@/lib/schemas'

/** One slice of the model-usage pie: a model name with its session count, effective token total, and cost for the selected range. */
interface ModelRow {
  model: string
  session_count: number
  effective_tokens: number
  cost_usd: number
}

/** Visible row with derived color + share once aggregated. */
interface VisibleModelRow extends ModelRow {
  color: string
  share: number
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
  payload?: Array<{ payload?: VisibleModelRow }>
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
 * Folds the per-model rows into the visible-with-color + share list
 * plus the dominant model row. Extracted so chrome + body share one
 * computation.
 */
function foldModels(data: ProjectModelsResponse): {
  visible: VisibleModelRow[]
  totalTokens: number
  dominant: VisibleModelRow | undefined
} {
  const models = (data.models ?? []) as ModelRow[]
  const totalTokens = models.reduce(
    (sum, model) => sum + model.effective_tokens,
    0,
  )
  const visible = models
    .filter((model) => model.effective_tokens > 0)
    .map((model, modelIndex) => ({
      ...model,
      color: modelColor(model.model, modelIndex),
      share: totalTokens > 0 ? model.effective_tokens / totalTokens : 0,
    }))
    .sort((first, second) => second.effective_tokens - first.effective_tokens)
  return { visible, totalTokens, dominant: visible[0] }
}

/** Headline effective-token total rendered in MagpieCard's actions slot. */
function ModelsTotalActions({
  totalTokens,
}: {
  totalTokens: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {fmtTokens(totalTokens)}
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        effective tokens
      </p>
    </div>
  )
}

/**
 * Body of the loaded card: donut + per-model breakdown. Takes the
 * already-folded `visible` rows from {@link foldModels} as a prop so
 * the chrome's `visibleCount` / `dominant` / `totalTokens` and this
 * body share *one* fold call per render — the wrapper has the only
 * `foldModels(data)` invocation in this file.
 */
function ProjectModelsBody({
  visible,
}: {
  visible: VisibleModelRow[]
}): React.ReactElement {
  if (visible.length === 0) {
    return <EmptyState message="No model data" />
  }
  return (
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
                <span className="truncate text-foreground" title={row.model}>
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
  )
}

/**
 * Projects-page panel breaking spend down by model — donut + legend.
 * Mirrors the tokens-page `TokensByModel` card so the two read as one
 * system. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function ProjectModelsCard(
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
  const query = useProjectModels(hash, range)
  const { data } = query

  // Single fold call so we don't redo filter→map→sort just for the
  // subtitle (per PR #340 takedown on the analogous TokensByModel
  // chrome). See feedback_apply_review_findings_before_next_commit.
  // `visible` threads down into the body as a prop so the body does
  // not re-invoke foldModels — the wrapper is the only fold site.
  const folded = data ? foldModels(data) : null
  const visibleCount = folded?.visible.length ?? 0
  const dominant = folded?.dominant
  const totalTokens = folded?.totalTokens ?? 0
  const visibleRows = folded?.visible ?? []

  const subtitle = data
    ? `${visibleCount} model${visibleCount === 1 ? '' : 's'}` +
      (dominant ? ` · top: ${shortModel(dominant.model)}` : '')
    : undefined
  const actions =
    data !== undefined ? <ModelsTotalActions totalTokens={totalTokens} /> : null

  return (
    <MagpieCard
      id={id}
      title="Models"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="models" />
        )}
      >
        {(_loaded: ProjectModelsResponse): React.ReactElement => (
          <ProjectModelsBody visible={visibleRows} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
