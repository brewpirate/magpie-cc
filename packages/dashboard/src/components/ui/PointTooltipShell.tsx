import type React from 'react'
import { ChartTooltip } from '@/components/ui/ChartTooltip'

/**
 * Props for {@link PointTooltipShell}. `active` / `payload` / `label` are the
 * fields Recharts injects when it clones a tooltip element into a chart's
 * `<Tooltip content={…}>`; the generic `Point` is the per-datum payload shape
 * the hovered series carries.
 */
export interface PointTooltipShellProps<Point> {
  active?: boolean
  payload?: Array<{ payload?: Point }>
  label?: string
  /**
   * Renders the tooltip body from the hovered datum. Only called once the
   * tooltip is active and a point payload is present, so `point` is non-null.
   */
  children: (point: Point) => React.ReactNode
}

/**
 * Scaffold for a single-datum (line/area) chart tooltip: the active/empty
 * guard, the `point = payload[0].payload` extraction, the {@link ChartTooltip}
 * surface, and the muted `{label}` header over a `space-y-0.5` body. Returns
 * null when the tooltip is inactive or has no datum.
 *
 * The usage-history card and the tokens-timeline card inlined a byte-for-byte
 * copy of this guard-and-header scaffold. That scaffold is shared knowledge —
 * how a point-series tooltip guards itself and titles its card — so it lives
 * here once. The per-series rows legitimately differ between the two charts
 * (percentages keyed by a colour/label map vs token totals from a series
 * const, plus a total/cost footer), so the body is a render-prop slot rather
 * than baked in.
 *
 * @typeParam Point - The datum payload shape the hovered series carries
 */
export function PointTooltipShell<Point>({
  active,
  payload,
  label,
  children,
}: PointTooltipShellProps<Point>): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <ChartTooltip>
      <p className="mb-1.5 font-mono text-muted-foreground text-xs">{label}</p>
      <div className="space-y-0.5">{children(point)}</div>
    </ChartTooltip>
  )
}
