import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { useProjectCardScope } from './useProjectCardScope'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartStatRow } from '@/components/ui/ChartStatRow'
import { DonutChart } from '@/components/ui/DonutChart'
import { ModelShareRow } from '@/components/ui/ModelShareRow'
import { EmptyState } from '@/components/ui/Skeleton'
import { SlicePieTooltip } from '@/components/ui/SlicePieTooltip'
import { useProjectModels } from '@/hooks/useQueries'
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'
import { modelColor } from '@/lib/model-colors'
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
  return (
    <SlicePieTooltip
      active={active}
      payload={payload}
      colorOf={(row: VisibleModelRow): string => row.color}
      headerOf={(row: VisibleModelRow): string => shortModel(row.model)}
    >
      {(row: VisibleModelRow): React.ReactNode => (
        <>
          <ChartStatRow label="Effective">
            {fmtTokens(row.effective_tokens)}
          </ChartStatRow>
          <ChartStatRow label="Sessions">{row.session_count}</ChartStatRow>
          <ChartStatRow label="Share">
            {(row.share * 100).toFixed(1)}%
          </ChartStatRow>
          {row.cost_usd > 0 && (
            <ChartStatRow label="Cost">{fmtCost(row.cost_usd)}</ChartStatRow>
          )}
        </>
      )}
    </SlicePieTooltip>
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
      <p className="text-display text-foreground">{fmtTokens(totalTokens)}</p>
      <p className="mt-0.5 font-sans text-muted-foreground text-xs">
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
      <DonutChart
        className="relative h-chart-sm w-full"
        data={visible}
        dataKey="effective_tokens"
        nameKey="model"
        keyOf={(row: VisibleModelRow): string => row.model}
        colorOf={(row: VisibleModelRow): string => row.color}
        innerRadius={42}
        outerRadius={62}
        tooltip={<PieTooltip />}
        centerValue={visible.length}
        centerLabel="models"
      />
      <div className="space-y-1.5">
        {visible.map((row) => (
          <ModelShareRow
            key={row.model}
            color={row.color}
            label={shortModel(row.model)}
            title={row.model}
            share={row.share}
            sharePrecision={0}
            meta={
              <>
                <span>{fmtTokens(row.effective_tokens)} eff</span>
                <span>{row.session_count} sessions</span>
                {row.cost_usd > 0 && <span>{fmtCost(row.cost_usd)}</span>}
              </>
            }
          />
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
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped (#338): hash + range come from the project PageProvider.
  const { hash, range } = useProjectCardScope()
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
      defaultColSpan={6}
      defaultRowSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="models">
        {(_loaded: ProjectModelsResponse): React.ReactElement => (
          <ProjectModelsBody visible={visibleRows} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
