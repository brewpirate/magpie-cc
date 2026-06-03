import type React from 'react'
import { CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtTokens } from '@/lib/format'

/**
 * The shared axis frame for the two tokens-page area charts — the
 * `CartesianGrid`, the `timestamp` X axis, the token-count Y axis, and the
 * `Tooltip` cursor styling that the Burn timeline (`TokensTimeline`) and the
 * Effective-vs-raw panel (`EffectiveVsRawPanel`) render identically.
 *
 * Both charts plot the same axes against the same `TokensTimelineResponse`
 * shape (a `timestamp`-keyed X axis and a {@link fmtTokens}-formatted token Y
 * axis), so this block is genuine shared vocabulary: a restyle of the
 * token-chart axes — tick size, grid opacity, Y-axis width — must land in both
 * charts at once. Previously each chart inlined a byte-identical copy of this
 * 28-line block (flagged structural clone `dup:505f0b5d`). The only piece that
 * legitimately differs between the two is the hover card, so it is injected via
 * `tooltipContent` rather than baked in here.
 *
 * **Why this returns an array of elements instead of being a wrapper
 * component.** Recharts' chart containers (`AreaChart`, etc.) discover their
 * axes, grid, and tooltip by scanning their *direct* element children for
 * recharts' own component types. A custom wrapper component placed in that
 * child list would be opaque to that scan, and the axes inside it would
 * silently fail to render. Returning a plain array and spreading it into the
 * chart's children (`{tokenTimelineAxes(<CustomTooltip />)}`) keeps each
 * element a direct child after React flattens the array, so recharts still
 * finds every axis. Each element carries a stable `key` because it lives in an
 * array.
 *
 * @param tooltipContent - The chart's own hover-card element, handed to the
 *   `Tooltip`'s `content`. Recharts clones it with the active payload on hover.
 * @returns The four recharts axis/grid/tooltip elements, in render order.
 */
export function tokenTimelineAxes(
  tooltipContent: React.ReactElement,
): React.ReactElement[] {
  return [
    <CartesianGrid
      key="grid"
      strokeDasharray="3 3"
      vertical={false}
      stroke="var(--border)"
      strokeOpacity={0.5}
    />,
    <XAxis
      key="x-axis"
      dataKey="timestamp"
      tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
      axisLine={false}
      tickLine={false}
      minTickGap={24}
    />,
    <YAxis
      key="y-axis"
      tickFormatter={fmtTokens}
      tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
      axisLine={false}
      tickLine={false}
      width={50}
    />,
    <Tooltip
      key="tooltip"
      cursor={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.3 }}
      content={tooltipContent}
    />,
  ]
}
