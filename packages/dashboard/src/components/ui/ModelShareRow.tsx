import type React from 'react'

/**
 * Props for {@link ModelShareRow}. `share` is the 0–1 fraction the row's bar
 * and percentage represent; `meta` is the per-row stat line under the bar,
 * which differs by chart (effective/raw/cost/density vs effective/sessions/
 * cost), so it is slotted rather than baked in.
 */
export interface ModelShareRowProps {
  /** Colour for the swatch and the share bar fill. */
  color: string
  /** Display name shown next to the swatch (already shortened by the caller). */
  label: React.ReactNode
  /** Hover title for the name (typically the full, unshortened id). */
  title?: string
  /** Share of the whole as a 0–1 fraction; drives the percentage and bar width. */
  share: number
  /** Decimal places for the rendered percentage (1 on the tokens page, 0 on projects). */
  sharePrecision?: number
  /** The per-row stat line rendered under the bar. */
  meta: React.ReactNode
}

/**
 * One legend row of a model-mix breakdown: a colour swatch, the model name, the
 * share percentage, a proportional share bar, and a slotted stat line beneath.
 * Shared by the tokens-page `TokensByModel` and the projects-page
 * `ProjectModelsCard`, which inlined a byte-for-byte copy of the swatch / name /
 * percentage / bar layout. That layout is shared knowledge — the two model
 * cards are meant to read as one system — so it lives here once. The stat line
 * legitimately differs between them and is passed as {@link ModelShareRowProps.meta}.
 *
 * @returns The rendered legend row
 */
export function ModelShareRow({
  color,
  label,
  title,
  share,
  sharePrecision = 1,
  meta,
}: ModelShareRowProps): React.ReactElement {
  const percentText = `${(share * 100).toFixed(sharePrecision)}%`
  // The bar width always uses one decimal so a tiny slice still shows a sliver,
  // independent of the label's rounding.
  const barWidth = `${(share * 100).toFixed(1)}%`
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-sm"
            style={{ background: color }}
          />
          {/* Model display name is a legend label → SANS (dual-typeface);
              the share % and meta stat line stay MONO as data. */}
          <span className="truncate font-sans text-foreground" title={title}>
            {label}
          </span>
        </div>
        <span className="shrink-0 text-foreground tabular-nums">
          {percentText}
        </span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full"
          style={{ width: barWidth, background: color }}
        />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0 font-mono text-muted-foreground text-xs">
        {meta}
      </div>
    </div>
  )
}
