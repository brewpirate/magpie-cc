import type React from 'react'
import { useMemo } from 'react'
import type { UsageHistoryResponse } from '@helios/core'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { useAccounts, useUsageHistory } from '@/hooks/useQueries'

/**
 * Stable colour palette for the dynamic weekly series. `session_used_pct` is
 * always rendered first in the canonical primary tone; weekly windows pull
 * from this list in encounter order so a given weekly key keeps the same
 * colour across renders.
 */
const WEEKLY_COLORS = [
  'var(--color-status-green)',
  'var(--color-status-amber)',
  'var(--accent)',
  'var(--secondary)',
  'var(--color-status-cyan)',
  'var(--color-status-orange)',
] as const

/**
 * `session_used_pct` is the only series guaranteed to exist on every point
 * (it tracks the rolling 5-hour Anthropic session window). Weekly windows
 * are discovered dynamically because Anthropic occasionally adds or renames
 * them and the schema declares the field as an open record.
 */
const SESSION_SERIES_KEY = 'session_used_pct'
/** Operator-facing label for the session series — short so the legend fits next to the dynamic weekly windows on a 4-column card. */
const SESSION_SERIES_LABEL = '5h session'
/** Primary brand tone for the session series — picks the brand colour so the always-present series stays visually anchored regardless of which weekly windows Anthropic happens to report. */
const SESSION_SERIES_COLOR = 'var(--primary)'

/**
 * Flat shape Recharts consumes per X tick — `ts` for the axis, then one key
 * per Area series. We coerce nulls to 0 here so a missing capture doesn't
 * leave a hole in the stacked render (the underlying snapshot was simply
 * disabled at that instant).
 */
interface ChartPoint {
  ts: string
  [seriesKey: string]: string | number
}

/**
 * Trims an ISO timestamp to a compact day-or-hour label. Snapshots accrue
 * every five minutes so the X-axis density needs the time-of-day suffix to
 * stay readable; the year is always dropped.
 */
function fmtTimestamp(timestamp: string): string {
  return timestamp.slice(5, 16)
}

/**
 * Hover card listing every series with its value at the hovered bucket.
 * Hidden when the bucket has no data (matches `TokensTimeline`'s tooltip
 * shape so the operator's eye doesn't have to re-train).
 */
function ChartHoverCard({
  active,
  payload,
  label,
  seriesOrder,
  colorByKey,
  labelByKey,
}: {
  active?: boolean
  payload?: Array<{ payload?: ChartPoint }>
  label?: string
  seriesOrder: readonly string[]
  colorByKey: Record<string, string>
  labelByKey: Record<string, string>
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <ChartTooltip>
      <p className="mb-1.5 font-mono text-muted-foreground text-xs">{label}</p>
      <div className="space-y-0.5">
        {seriesOrder.map((seriesKey) => {
          const rawValue = point[seriesKey]
          if (typeof rawValue !== 'number') return null
          return (
            <div
              key={seriesKey}
              className="flex items-center gap-2 font-mono text-xs"
            >
              <span
                aria-hidden
                className="size-1.5 rounded-sm"
                style={{ background: colorByKey[seriesKey] }}
              />
              <span className="text-muted-foreground">
                {labelByKey[seriesKey] ?? seriesKey}
              </span>
              <span className="ml-auto text-foreground">
                {rawValue.toFixed(0)}%
              </span>
            </div>
          )
        })}
      </div>
    </ChartTooltip>
  )
}

/**
 * Per-account usage time series chart (issue #306, Phase 4). Plots the
 * 5-hour Anthropic session window utilization plus each weekly window
 * Anthropic reports. Backed by `account_usage_snapshots`, captured every
 * five minutes by the server's accounts capture loop — see
 * `lib/accounts/usage.ts`'s snapshot writer.
 *
 * Defaults to the currently-active account (mirrors `AccountSwitcherCard`'s
 * implicit subject); when no account is active the card renders a quiet
 * empty state rather than disappearing — the slot reserves space below the
 * switcher card so the page layout stays stable across account churn.
 */
/**
 * Body of the loaded card: stacked-area chart of session + weekly
 * usage windows + a legend strip. Extracted so the lifecycle wrapper
 * sees non-null data.
 */
function UsageHistoryBody({
  data,
}: {
  data: UsageHistoryResponse
}): React.ReactElement {
  // Discover the weekly series keys in encounter order. Order matters
  // because it drives the colour assignment below — keep it stable
  // across re-renders or the chart visibly redraws on every poll.
  const { chartData, weeklyKeys } = useMemo(() => {
    const discoveredKeys: string[] = []
    const seenKeys = new Set<string>()
    const points: ChartPoint[] = data.points.map((point) => {
      const row: ChartPoint = {
        ts: fmtTimestamp(point.ts),
        [SESSION_SERIES_KEY]: point.session_used_pct ?? 0,
      }
      for (const weeklyKey of Object.keys(point.weekly)) {
        if (!seenKeys.has(weeklyKey)) {
          seenKeys.add(weeklyKey)
          discoveredKeys.push(weeklyKey)
        }
        row[weeklyKey] = point.weekly[weeklyKey] ?? 0
      }
      return row
    })
    return { chartData: points, weeklyKeys: discoveredKeys }
  }, [data])

  // Series rendering order: session first (primary tone, always
  // present), then weekly windows in encounter order. Tooltip +
  // legend iterate this same list so they cannot drift apart.
  const seriesOrder: readonly string[] = [SESSION_SERIES_KEY, ...weeklyKeys]
  const colorByKey: Record<string, string> = {
    [SESSION_SERIES_KEY]: SESSION_SERIES_COLOR,
  }
  const labelByKey: Record<string, string> = {
    [SESSION_SERIES_KEY]: SESSION_SERIES_LABEL,
  }
  for (let weeklyIndex = 0; weeklyIndex < weeklyKeys.length; weeklyIndex++) {
    const weeklyKey = weeklyKeys[weeklyIndex]
    if (weeklyKey === undefined) continue
    const paletteColor =
      WEEKLY_COLORS[weeklyIndex % WEEKLY_COLORS.length] ?? WEEKLY_COLORS[0]
    colorByKey[weeklyKey] = paletteColor
    labelByKey[weeklyKey] = weeklyKey
  }

  return (
    <>
      <p className="mb-3 text-muted-foreground text-xs">
        Anthropic-reported utilization captured every five minutes for the
        currently-active account. Session = the rolling 5-hour window; weekly
        windows track the named caps Anthropic surfaces.
      </p>
      {chartData.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-muted-foreground text-sm">
          No usage snapshots yet — the capture loop populates this every five
          minutes once an account is active.
        </div>
      ) : (
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            >
              <defs>
                {seriesOrder.map((seriesKey) => (
                  <linearGradient
                    key={seriesKey}
                    id={`usage-history-${seriesKey}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor={colorByKey[seriesKey]}
                      stopOpacity={0.45}
                    />
                    <stop
                      offset="100%"
                      stopColor={colorByKey[seriesKey]}
                      stopOpacity={0}
                    />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border)"
                strokeOpacity={0.5}
              />
              <XAxis
                dataKey="ts"
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={(percentValue: number) => `${percentValue}%`}
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                width={40}
                domain={[0, 100]}
              />
              <Tooltip
                cursor={{
                  stroke: 'var(--muted-foreground)',
                  strokeOpacity: 0.3,
                }}
                content={
                  <ChartHoverCard
                    seriesOrder={seriesOrder}
                    colorByKey={colorByKey}
                    labelByKey={labelByKey}
                  />
                }
              />
              {seriesOrder.map((seriesKey) => (
                <Area
                  key={seriesKey}
                  type="monotone"
                  dataKey={seriesKey}
                  stroke={colorByKey[seriesKey]}
                  strokeWidth={1.5}
                  fill={`url(#usage-history-${seriesKey})`}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      {chartData.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
          {seriesOrder.map((seriesKey) => (
            <span key={seriesKey} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block size-2 rounded-sm"
                style={{ background: colorByKey[seriesKey] }}
              />
              <span>{labelByKey[seriesKey]}</span>
            </span>
          ))}
        </div>
      )}
    </>
  )
}

/**
 * Card surfacing the usage-history time series for the currently-
 * active account. Composes the Magpie card system:
 * {@link MagpieCard} owns chrome, {@link MagpieQueryCard} owns
 * lifecycle. The card renders a quiet empty state rather than
 * disappearing when no account is active — the slot reserves space
 * below the switcher card so the page layout stays stable across
 * account churn.
 */
export function UsageHistoryCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const accountsQuery = useAccounts()
  const activeAccountId = accountsQuery.data?.active ?? null

  // The hook accepts an optional accountId; passing undefined lets
  // the server resolve "currently active" on its end. We pass the
  // explicit id when we have it so the card stops re-fetching on
  // every account switcher refetch (which would otherwise invalidate
  // the implicit-active query key).
  const historyQuery = useUsageHistory(
    activeAccountId !== null ? { accountId: activeAccountId } : {},
  )

  return (
    <MagpieCard id={id} title="Usage history" {...gridProps}>
      <MagpieQueryCard
        query={historyQuery}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="usage history" />
        )}
      >
        {(loaded: UsageHistoryResponse): React.ReactElement => (
          <UsageHistoryBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
