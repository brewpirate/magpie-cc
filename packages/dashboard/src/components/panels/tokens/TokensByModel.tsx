import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartStatRow } from '@/components/ui/ChartStatRow'
import { DonutChart } from '@/components/ui/DonutChart'
import { ModelShareRow } from '@/components/ui/ModelShareRow'
import { EmptyState } from '@/components/ui/Skeleton'
import { SlicePieTooltip } from '@/components/ui/SlicePieTooltip'
import { useTokensByModel } from '@/hooks/useQueries'
import type { TokensByModelResponse, TokensByModelRow } from '@/lib/api'
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'
import { modelColor } from '@/lib/model-colors'
import { useTokensQuery } from './useTokensQuery'

/**
 * Dollars per million effective tokens — the unit that lets you
 * compare model efficiency regardless of how much each was used.
 * Cost-only ranking would punish high-volume models even when their
 * per-token rate is competitive.
 */
function fmtCostPerMtok(
  costUsd: number | null,
  effectiveTokens: number,
): string {
  if (costUsd == null || effectiveTokens === 0) return '—'
  const micro = (costUsd / effectiveTokens) * 1_000_000
  return `$${micro.toFixed(2)}/Mtok`
}

/**
 * Output-token share as "% out". High density means the model spent
 * its budget generating rather than re-reading context — a signal
 * that the agent was productive vs. trapped in a re-read loop.
 */
function fmtOutputDensity(density: number | null): string {
  if (density == null) return '—'
  return `${Math.round(density * 100)}% out`
}

/**
 * Hover card for a slice of the per-model token pie — names the
 * model and surfaces its tokens, cost, share, and output density so
 * an operator can compare which models are carrying the spend at a
 * glance without reading the legend table.
 */
function PieTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: TokensByModelRow & { color: string } }>
}): React.ReactElement | null {
  return (
    <SlicePieTooltip
      active={active}
      payload={payload}
      colorOf={(row: TokensByModelRow & { color: string }): string => row.color}
      headerOf={(row: TokensByModelRow & { color: string }): string =>
        shortModel(row.model)
      }
    >
      {(row: TokensByModelRow & { color: string }): React.ReactNode => (
        <>
          <ChartStatRow label="Effective">
            {fmtTokens(row.effective_tokens)}
          </ChartStatRow>
          <ChartStatRow label="Raw">{fmtTokens(row.tokens)}</ChartStatRow>
          <ChartStatRow label="Share">
            {(row.share * 100).toFixed(1)}%
          </ChartStatRow>
          {row.cost_usd != null && (
            <ChartStatRow label="Cost">{fmtCost(row.cost_usd)}</ChartStatRow>
          )}
          {row.avg_output_density != null && (
            <ChartStatRow label="Output density">
              {fmtOutputDensity(row.avg_output_density)}
            </ChartStatRow>
          )}
        </>
      )}
    </SlicePieTooltip>
  )
}

/**
 * Folds the per-model rows into the visible-with-color list +
 * aggregate totals. Extracted so chrome + body share one computation.
 */
function foldByModel(data: TokensByModelResponse): {
  visible: Array<TokensByModelRow & { color: string }>
  totalEffective: number
  totalCost: number
  dominant: (TokensByModelRow & { color: string }) | undefined
} {
  const visible: Array<TokensByModelRow & { color: string }> = data.models
    .filter((row) => row.effective_tokens > 0 || row.share > 0)
    .map((row, modelIndex) => ({
      ...row,
      color: modelColor(row.model, modelIndex),
    }))
  const totalEffective = visible.reduce(
    (sum, row) => sum + row.effective_tokens,
    0,
  )
  const totalCost = visible.reduce((sum, row) => sum + (row.cost_usd ?? 0), 0)
  return { visible, totalEffective, totalCost, dominant: visible[0] }
}

/** Headline effective-tokens block rendered in actions slot. */
function EffectiveActions({
  totalEffective,
}: {
  totalEffective: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="text-display text-foreground">
        {fmtTokens(totalEffective)}
      </p>
      <p className="mt-0.5 text-label text-muted-foreground">
        effective tokens
      </p>
    </div>
  )
}

/** Body of the loaded card: donut chart + per-model breakdown. */
function TokensByModelBody({
  data,
}: {
  data: TokensByModelResponse
}): React.ReactElement {
  const { visible, totalCost } = foldByModel(data)
  if (visible.length === 0) {
    return <EmptyState message="No tokens recorded by model" />
  }
  return (
    <div className="md:grid-chart-legend grid grid-cols-1 gap-4">
      <DonutChart
        className="relative h-chart-md w-full"
        data={visible}
        dataKey="effective_tokens"
        nameKey="model"
        keyOf={(row: TokensByModelRow & { color: string }): string => row.model}
        colorOf={(row: TokensByModelRow & { color: string }): string =>
          row.color
        }
        innerRadius={55}
        outerRadius={80}
        tooltip={<PieTooltip />}
        centerValue={visible.length}
        centerLabel="models"
      />
      <div className="space-y-2">
        {visible.map((row) => (
          <ModelShareRow
            key={row.model}
            color={row.color}
            label={shortModel(row.model)}
            title={row.model}
            share={row.share}
            meta={
              <>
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
              </>
            }
          />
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
  )
}

/**
 * Tokens-page panel grouping spend by model. Composes the Magpie
 * card system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function TokensByModel(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Active window comes from page context (the page owns the range/window
  // controls), not a prop — the uniform card-library signature (#338).
  const tokensQuery = useTokensQuery()
  const query = useTokensByModel(tokensQuery)
  const { data } = query

  // Pre-compute chrome figures. `foldByModel` runs the full
  // filter→map→reduce chain, so destructure from a single call rather
  // than calling it twice for `dominant` + `totalEffective`.
  const visibleCount = data
    ? data.models.filter((row) => row.effective_tokens > 0 || row.share > 0)
        .length
    : 0
  const folded = data ? foldByModel(data) : null
  const dominant = folded?.dominant
  const totalEffective = folded?.totalEffective ?? 0

  const subtitle = data
    ? `${visibleCount} model${visibleCount === 1 ? '' : 's'}` +
      (dominant ? ` · dominant: ${shortModel(dominant.model)}` : '')
    : undefined
  const actions =
    data !== undefined ? (
      <EffectiveActions totalEffective={totalEffective} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="By model"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={6}
      defaultRowSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="by model">
        {(loaded: TokensByModelResponse): React.ReactElement => (
          <TokensByModelBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
