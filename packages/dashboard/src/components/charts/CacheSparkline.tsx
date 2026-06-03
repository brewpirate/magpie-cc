import type React from 'react'
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { mergeClassNames } from '@/components/ui/utils'
import { fmtBigInt, formatShortDate } from '@/lib/format'
import { ratioTone } from '@/lib/tone'

/**
 * The cache hit-rate (0–1) the dashboard treats as healthy. Drawn as a dashed
 * reference line on every cache sparkline so a day falling below it stands out
 * at a glance. Shared by both cache cards (the command-page
 * `CacheEfficiencyCard` and the projects-page `ProjectCacheCard`) so the target
 * they chart is defined exactly once.
 */
export const TARGET_HIT_RATE = 0.7

/**
 * The minimum row shape {@link CacheSparkTooltip} reads directly. Every cache
 * daily row — whatever else it carries — has a `date` and a `hit_rate`. The
 * secondary token figure each card shows differs (billable tokens vs cached
 * tokens), so the caller supplies it via the `secondary` accessor rather than
 * it being baked in here.
 */
interface CacheSparkRow {
  date: string
  hit_rate: number
}

/**
 * Hover card shared by both cache hit-rate sparklines. Shows the hovered day's
 * date, its hit-rate percentage toned by {@link ratioTone}, and one secondary
 * token figure.
 *
 * Both cache cards previously inlined a near-identical copy of this layout. The
 * knowledge test holds: they render the same hover-card vocabulary and must
 * change together if it changes. The only thing that legitimately differs is
 * which token figure the second line reports, so that single axis is injected
 * via `secondary` (`Row` is inferred from the accessor's annotation at each call
 * site) while the layout lives here once. (ProjectCacheCard's tooltip previously
 * hard-set `text-[10px]`; rows now use the `text-xs` CacheEfficiencyCard already
 * used, retiring that arbitrary-Tailwind value.)
 *
 * `active` / `payload` are injected by Recharts when it clones this element into
 * the chart's `<Tooltip content={…}>`; callers supply only `secondary`.
 *
 * @param secondary - Maps the hovered row to the second line's value + label,
 *   e.g. `(row) => ({ value: row.cache_read, label: 'cached' })`.
 */
export function CacheSparkTooltip<Row extends CacheSparkRow>({
  active,
  payload,
  secondary,
}: {
  active?: boolean
  payload?: Array<{ payload?: Row }>
  secondary: (row: Row) => { value: number; label: string }
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  const { value, label } = secondary(row)
  return (
    <ChartTooltip>
      <p className="font-mono text-muted-foreground text-xs">
        {formatShortDate(row.date)}
      </p>
      <div className="mt-1 flex items-baseline gap-2 font-mono">
        <span className={ratioTone(row.hit_rate)}>
          {(row.hit_rate * 100).toFixed(1)}%
        </span>
        <span className="text-muted-foreground text-xs">
          {fmtBigInt(value)} {label}
        </span>
      </div>
    </ChartTooltip>
  )
}

/**
 * Shared gradient-area sparkline for daily cache hit-rate. Both cache cards
 * render the exact same Recharts `AreaChart` frame — the green gradient fill,
 * the dashed {@link TARGET_HIT_RATE} reference line, and the monotone `hit_rate`
 * area — and used to inline byte-for-byte copies of it (differing only in a
 * gradient-element `id` and the wrapper's min-height). This component is the
 * single source so a change to the sparkline shape lands in both places at once.
 *
 * The hover tooltip is a prop rather than baked in: each card configures its own
 * {@link CacheSparkTooltip} with the secondary token figure it wants to show.
 *
 * @param data - Per-day rows; only the numeric `hit_rate` (0–1) field is plotted
 * @param tooltip - The Recharts hover-tooltip element to render
 * @param className - Extra classes merged onto the sizing wrapper; a
 *   caller-provided `min-h-*` wins over the default via tailwind-merge
 */
export function CacheSparkline({
  data,
  tooltip,
  className,
}: {
  data: Array<{ hit_rate: number }>
  tooltip: React.ReactElement
  className?: string
}): React.ReactElement {
  return (
    <div className={mergeClassNames('min-h-20 flex-1', className)}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
        >
          <defs>
            <linearGradient
              id="cache-sparkline-fill"
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop
                offset="0%"
                stopColor="var(--color-status-green)"
                stopOpacity={0.4}
              />
              <stop
                offset="100%"
                stopColor="var(--color-status-green)"
                stopOpacity={0}
              />
            </linearGradient>
          </defs>
          <ReferenceLine
            y={TARGET_HIT_RATE}
            stroke="var(--muted-foreground)"
            strokeDasharray="2 3"
            strokeOpacity={0.6}
          />
          <Tooltip
            cursor={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.3 }}
            content={tooltip}
          />
          <Area
            type="monotone"
            dataKey="hit_rate"
            stroke="var(--color-status-green)"
            strokeWidth={1.75}
            fill="url(#cache-sparkline-fill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
