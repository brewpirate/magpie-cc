import type React from 'react'
import { ChartSwatchHeader } from '@/components/ui/ChartStatRow'
import { ChartTooltip } from '@/components/ui/ChartTooltip'

/**
 * Props for {@link SlicePieTooltip}. `active` / `payload` are injected by
 * Recharts when it clones the tooltip element into a pie/donut's
 * `<Tooltip content={…}>`; the generic `Row` is the hovered slice's datum.
 */
export interface SlicePieTooltipProps<Row> {
  active?: boolean
  payload?: Array<{ payload?: Row }>
  /** Swatch colour for the header, matching the hovered slice fill. */
  colorOf: (row: Row) => string
  /** The header name node for the hovered slice (e.g. a shortened model id). */
  headerOf: (row: Row) => React.ReactNode
  /**
   * Renders the stat rows for the hovered slice. Only called once the tooltip
   * is active and a slice payload is present, so `row` is non-null. Typically a
   * sequence of {@link ChartStatRow} elements.
   */
  children: (row: Row) => React.ReactNode
}

/**
 * Scaffold for a pie/donut slice tooltip: the active/empty guard, the
 * `row = payload[0].payload` extraction, the {@link ChartTooltip} surface, a
 * {@link ChartSwatchHeader} (slice colour + name), and the `space-y-0.5`
 * stat-row body wrapper. Returns null when the tooltip is inactive or has no
 * slice.
 *
 * Every pie/donut tooltip in the dashboard (TokensByModel, ProjectModelsCard,
 * TokensByProject, ContextWindowCard, TokenBreakdownCard) inlined this same
 * guard-plus-swatch-header scaffold; once the swatch header and stat rows were
 * factored into shared atoms, the surrounding scaffold itself became a clone.
 * It is shared knowledge — how a slice tooltip guards, frames, and titles
 * itself — so it lives here once. Each tooltip keeps only its own derived
 * values and stat-row sequence, passed via {@link SlicePieTooltipProps.children}.
 *
 * @typeParam Row - The hovered slice's datum shape
 */
export function SlicePieTooltip<Row>({
  active,
  payload,
  colorOf,
  headerOf,
  children,
}: SlicePieTooltipProps<Row>): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <ChartTooltip>
      <ChartSwatchHeader color={colorOf(row)}>
        {headerOf(row)}
      </ChartSwatchHeader>
      <div className="space-y-0.5 font-mono text-xs">{children(row)}</div>
    </ChartTooltip>
  )
}
