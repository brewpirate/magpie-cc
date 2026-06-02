import type React from 'react'
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { mergeClassNames } from '@/components/ui/utils'
import { OUTCOME_LEGEND_COLORS, OUTCOME_ORDER } from '@/lib/chartConfigs'
import { formatShortDate } from '@/lib/format'
import type { OutcomeDay } from '@/lib/schemas'

/**
 * The per-outcome `<Bar>` stack shared by every daily-outcome chart
 * (session-outcomes card, project timeline, and the cost-by-outcome card,
 * whose surrounding axes differ but whose stacked bars are identical). One
 * `<Bar>` per {@link OUTCOME_ORDER} key, coloured by
 * {@link OUTCOME_LEGEND_COLORS}, with the top of the stack (`errored`)
 * carrying the rounded corner.
 *
 * Returned as an array of elements rather than wrapped in a component because
 * Recharts resolves `<BarChart>` children by inspecting each child's element
 * type — a wrapper component would hide the `<Bar>`s from that scan and they
 * would not render. Rendered as `{outcomeStackBars()}` inside a `<BarChart>`,
 * this is behaviourally identical to inlining the `.map`.
 */
export function outcomeStackBars(): React.ReactElement[] {
  return OUTCOME_ORDER.map((key) => (
    <Bar
      key={key}
      dataKey={key}
      stackId="a"
      fill={OUTCOME_LEGEND_COLORS[key]}
      radius={key === 'errored' ? [2, 2, 0, 0] : 0}
    />
  ))
}

/**
 * Shared stacked-bar chart for daily session outcomes. Both the
 * session-outcomes metrics card and the project timeline panel render the
 * exact same Recharts stack — same axes, same `barCategoryGap`/margin, same
 * per-outcome `<Bar>` styling keyed by {@link OUTCOME_ORDER} and coloured by
 * {@link OUTCOME_LEGEND_COLORS}. The two used to inline an identical block;
 * this component is the single source so a change to the chart shape (a new
 * axis tick, a different stack radius) lands in both places at once.
 *
 * The hover tooltip is intentionally a prop rather than baked in: the two
 * call sites format the tooltip slightly differently (font size, whether the
 * date label is run through {@link formatShortDate}), so each passes its own
 * `<ChartTooltipContent />` element while sharing the chart frame.
 *
 * @param daily - Per-day outcome rows; one stacked bar is rendered per row
 * @param tooltip - The Recharts hover-tooltip content element to render
 * @param className - Extra classes merged onto the chart's sizing wrapper;
 *   a caller-provided `min-h-*` wins over the default via `tailwind-merge`
 */
export function OutcomesBarChart({
  daily,
  tooltip,
  className,
}: {
  daily: OutcomeDay[]
  tooltip: React.ReactElement
  className?: string
}): React.ReactElement {
  return (
    <div className={mergeClassNames('min-h-36 flex-1', className)}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={daily}
          barCategoryGap="20%"
          margin={{ top: 4, right: 4, bottom: 0, left: -24 }}
        >
          <XAxis
            dataKey="date"
            tickFormatter={formatShortDate}
            tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
            axisLine={false}
            tickLine={false}
            width={28}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
            content={tooltip}
          />
          {outcomeStackBars()}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
