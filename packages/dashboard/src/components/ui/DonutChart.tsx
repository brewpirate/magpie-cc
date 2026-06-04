import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

/**
 * Props for {@link DonutChart}. The generic `Row` is the per-slice datum; the
 * chart reads `dataKey` off it for the slice value and calls `colorOf` for the
 * fill, so callers keep their own row shape and colour rule.
 */
export interface DonutChartProps<Row> {
  /** The slices to render; one `<Cell>` per row. */
  data: readonly Row[]
  /** Numeric field on `Row` whose value sizes each slice. */
  dataKey: keyof Row & string
  /** Field on `Row` Recharts uses as the slice name (tooltip `nameKey`). */
  nameKey: keyof Row & string
  /** Stable React key per row, also used as the `<Cell>` key. */
  keyOf: (row: Row) => string
  /** CSS colour for a row's slice and legend swatch. */
  colorOf: (row: Row) => string
  /** Inner radius of the donut hole. */
  innerRadius: number
  /** Outer radius of the donut. */
  outerRadius: number
  /** The configured Recharts tooltip element to render on hover. */
  tooltip: React.ReactElement
  /** Big number shown in the donut hole (e.g. the slice count). */
  centerValue: React.ReactNode
  /** Small uppercase caption under the center value (e.g. `models`). */
  centerLabel: React.ReactNode
  /** Extra classes for the sizing wrapper (callers set the height, e.g. `h-chart-md`). */
  className?: string
}

/**
 * Shared donut (ring pie) chart with a centred value/label overlay. The
 * per-model and per-project token charts (TokensByModel, ProjectModelsCard,
 * TokensByProject) each inlined a byte-for-byte copy of the same `<PieChart>` /
 * `<Pie>` configuration — same `paddingAngle`, card-coloured stroke, disabled
 * animation, per-row `<Cell>` fill, and the absolutely-positioned centre
 * overlay. That donut configuration is shared knowledge; a change to the ring
 * styling must land on all three at once, so it lives here once.
 *
 * The genuinely per-chart values — the radii, the colour rule, the centre text,
 * and the tooltip — are props, so the three charts share the frame while
 * keeping their own colour scheme (brand-by-model vs hashed-by-project) and
 * their own hover card.
 *
 * @typeParam Row - The per-slice datum shape
 */
export function DonutChart<Row>({
  data,
  dataKey,
  nameKey,
  keyOf,
  colorOf,
  innerRadius,
  outerRadius,
  tooltip,
  centerValue,
  centerLabel,
  className,
}: DonutChartProps<Row>): React.ReactElement {
  return (
    <div className={className}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart>
          <Pie
            // Recharts types `data` as a mutable array; this cast drops our
            // `readonly` only at the boundary. Safe — Recharts reads the slice
            // list to render and never mutates it.
            data={data as Row[]}
            dataKey={dataKey}
            nameKey={nameKey}
            innerRadius={innerRadius}
            outerRadius={outerRadius}
            paddingAngle={2}
            stroke="var(--card)"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {data.map((row) => (
              <Cell key={keyOf(row)} fill={colorOf(row)} />
            ))}
          </Pie>
          <Tooltip content={tooltip} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-bold font-mono text-foreground text-lg tabular-nums leading-none">
          {centerValue}
        </span>
        <span className="font-mono text-muted-foreground text-xs uppercase tracking-wider">
          {centerLabel}
        </span>
      </div>
    </div>
  )
}
