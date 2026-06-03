import type React from 'react'
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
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
 * One series entry as Recharts hands it to a custom tooltip's `content`
 * element: the stacked-bar value for a single outcome on the hovered day.
 * `dataKey` is the outcome key — used both as the row's text label and to look
 * up its legend swatch colour; `value` is that outcome's count (or cost) for
 * the day. `name` is Recharts' fallback series identifier, kept only as a last
 * resort React key when `dataKey` is somehow absent.
 */
interface OutcomeTooltipPayloadEntry {
  name?: string
  value?: number
  dataKey?: string
}

/** Props for {@link OutcomeChartTooltip}. `active` / `payload` / `label` are injected by Recharts when it clones the element into a chart's `<Tooltip content={…}>`; callers supply only the two formatter props. */
interface OutcomeChartTooltipProps {
  active?: boolean
  payload?: OutcomeTooltipPayloadEntry[]
  label?: string
  /**
   * Renders one numeric cell (each row's value and the total). Session-count
   * charts pass identity; the cost chart passes a currency formatter.
   */
  formatValue: (value: number) => React.ReactNode
  /**
   * Renders the day label at the top of the card. Defaults to showing the raw
   * label string; the project timeline passes {@link formatShortDate}.
   */
  formatLabel?: (label: string) => React.ReactNode
}

/**
 * Hover card shared by every daily-outcome stacked-bar chart (the
 * session-outcomes card, the cost-by-outcome card, and the project timeline).
 * Lists each non-zero outcome for the hovered day — a colour swatch keyed by
 * {@link OUTCOME_LEGEND_COLORS}, the outcome name, and its value — then a
 * running-total row.
 *
 * All three call sites previously inlined a byte-for-byte copy of this layout.
 * The knowledge test holds: they render the same hover-card vocabulary and must
 * change together if that layout changes. The only things that legitimately
 * differ between them are (1) how a numeric cell reads — a raw session count
 * vs a formatted dollar cost — and (2) whether the day label is pretty-printed.
 * Those two axes are injected via {@link OutcomeChartTooltipProps.formatValue}
 * and {@link OutcomeChartTooltipProps.formatLabel}; everything else lives here
 * once. (Font sizing is no longer an axis: the surrounding {@link ChartTooltip}
 * already supplies `text-xs`, so the rows simply inherit it — which also
 * retired the project timeline's old `text-[10px]` arbitrary-value override.)
 */
export function OutcomeChartTooltip({
  active,
  payload,
  label,
  formatValue,
  formatLabel,
}: OutcomeChartTooltipProps): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const total = payload.reduce(
    (sum, payloadEntry) => sum + (payloadEntry.value ?? 0),
    0,
  )
  // Default to the raw label so the two cards that don't pretty-print keep
  // their exact prior output; only the timeline overrides via formatLabel.
  const renderedLabel = formatLabel ? formatLabel(label ?? '') : label
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-muted-foreground text-xs">
        {renderedLabel}
      </p>
      <div className="space-y-0.5">
        {payload
          .filter((payloadEntry) => (payloadEntry.value ?? 0) > 0)
          .map((payloadEntry) => (
            <div
              key={payloadEntry.dataKey ?? payloadEntry.name}
              className="flex items-center gap-2 font-mono"
            >
              <span
                className="size-1.5 rounded-sm"
                style={{
                  background:
                    OUTCOME_LEGEND_COLORS[payloadEntry.dataKey ?? ''] ??
                    'var(--muted-foreground)',
                }}
              />
              <span className="text-muted-foreground">
                {payloadEntry.dataKey}
              </span>
              <span className="ml-auto text-foreground">
                {formatValue(payloadEntry.value ?? 0)}
              </span>
            </div>
          ))}
        {total > 0 && (
          <div className="mt-1 flex border-border border-t pt-1 font-mono text-muted-foreground">
            <span>total</span>
            <span className="ml-auto text-foreground">
              {formatValue(total)}
            </span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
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
 * The hover tooltip is intentionally a prop rather than baked in: each call
 * site passes its own configured {@link OutcomeChartTooltip} element (the cost
 * card formats values as currency; the timeline pretty-prints the day label),
 * while sharing this chart frame.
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
