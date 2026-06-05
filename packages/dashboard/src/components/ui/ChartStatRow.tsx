import type React from 'react'

/**
 * One muted-label / foreground-value row inside a chart hover tooltip — the
 * `Effective`, `Raw`, `Share`, `Cost`, etc. lines. The per-model and
 * per-project pie tooltips (TokensByModel, ProjectModelsCard, TokensByProject)
 * each inlined a byte-for-byte copy of this `flex justify-between` row for
 * every stat. The row layout is shared knowledge — a restyle of the tooltip
 * stat lines must land on every pie tooltip at once — so it lives here once.
 *
 * Dual-typeface: the left-hand label is descriptive text → SANS (Inter); the
 * right-hand value is a metric number → MONO + tabular-nums so the digits
 * align down a column of stacked rows. Previously both inherited the tooltip
 * container's `font-mono`, which made the descriptors read as code.
 *
 * @param label - The muted left-hand label (e.g. `Effective`)
 * @param children - The foreground right-hand value
 */
export function ChartStatRow({
  label,
  children,
}: {
  label: React.ReactNode
  children: React.ReactNode
}): React.ReactElement {
  return (
    <div className="flex justify-between gap-3">
      <span className="font-sans text-muted-foreground">{label}</span>
      <span className="font-mono text-foreground tabular-nums">{children}</span>
    </div>
  )
}

/**
 * Tooltip header line: a colour swatch matching the hovered slice, followed by
 * the slice's name. Shared by the per-model and per-project pie tooltips, which
 * inlined an identical swatch-plus-name header. The name content differs (a
 * shortened model id vs a parent/leaf project path), so it is passed as
 * `children`; the swatch + layout live here once.
 *
 * @param color - CSS colour for the swatch, matching the slice fill
 * @param children - The name node rendered next to the swatch
 */
export function ChartSwatchHeader({
  color,
  children,
}: {
  color: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <div className="mb-1 flex items-center gap-2">
      <span
        aria-hidden
        className="size-2 rounded-sm"
        style={{ background: color }}
      />
      <span className="font-mono text-foreground">{children}</span>
    </div>
  )
}
