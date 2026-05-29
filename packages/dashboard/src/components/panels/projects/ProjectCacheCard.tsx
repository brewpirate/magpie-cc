import type React from 'react'
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectCache } from '@/hooks/useQueries'
import { fmtBigInt, formatShortDate } from '@/lib/format'
import type { ProjectCacheResponse } from '@/lib/schemas'
import { ratioTone } from '@/lib/tone'

/** Shape of one day's cache datapoint plotted on this card's sparkline (date plus the hit-rate and the read/input counts behind it). */
interface CacheDailyRow {
  date: string
  hit_rate: number
  cache_read: number
  total_input: number
}

/** The cache hit-rate we consider healthy; drawn as a reference line so a reader can see at a glance whether the project is above or below target. */
const TARGET_HIT_RATE = 0.7

/**
 * Custom Recharts hover tooltip for the cache sparkline: shows the
 * hovered day's date and hit-rate (toned by {@link ratioTone}) plus the
 * raw read/input counts. Returns null when Recharts has no active point.
 */
function SparkTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: CacheDailyRow }>
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <ChartTooltip>
      <p className="font-mono text-[10px] text-muted-foreground">
        {formatShortDate(row.date)}
      </p>
      <div className="mt-1 flex items-baseline gap-2 font-mono">
        <span className={ratioTone(row.hit_rate)}>
          {(row.hit_rate * 100).toFixed(1)}%
        </span>
        <span className="text-[10px] text-muted-foreground">
          {fmtBigInt(row.cache_read)} cached
        </span>
      </div>
    </ChartTooltip>
  )
}

/**
 * Headline overall-hit-rate block rendered in MagpieCard's actions
 * slot, tone-coded by {@link ratioTone} so the chrome carries the
 * health signal even before the sparkline below renders.
 */
function HitRateActions({ overall }: { overall: number }): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={cn(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          ratioTone(overall),
        )}
      >
        {Math.round(overall * 100)}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        hit rate
      </p>
    </div>
  )
}

/** Body of the loaded card: sparkline + best/worst day footer. */
function ProjectCacheBody({
  data,
}: {
  data: ProjectCacheResponse
}): React.ReactElement {
  const daily = (data.daily ?? []) as CacheDailyRow[]
  if (daily.length === 0) {
    return <EmptyState message="No cache data in this range" />
  }
  const best = daily.reduce((max, row) =>
    row.hit_rate > max.hit_rate ? row : max,
  )
  const worst = daily.reduce((min, row) =>
    row.hit_rate < min.hit_rate ? row : min,
  )
  return (
    <>
      <div className="min-h-[100px] flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={daily}
            margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          >
            <defs>
              <linearGradient
                id="project-cache-fill"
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
              cursor={{
                stroke: 'var(--muted-foreground)',
                strokeOpacity: 0.3,
              }}
              content={<SparkTooltip />}
            />
            <Area
              type="monotone"
              dataKey="hit_rate"
              stroke="var(--color-status-green)"
              strokeWidth={1.75}
              fill="url(#project-cache-fill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px]">
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground uppercase tracking-wider">
            Best
          </span>
          <span className="text-foreground tabular-nums">
            {(best.hit_rate * 100).toFixed(1)}%
            <span className="ml-1 text-muted-foreground">
              {formatShortDate(best.date)}
            </span>
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground uppercase tracking-wider">
            Worst
          </span>
          <span className="text-foreground tabular-nums">
            {(worst.hit_rate * 100).toFixed(1)}%
            <span className="ml-1 text-muted-foreground">
              {formatShortDate(worst.date)}
            </span>
          </span>
        </div>
      </div>
    </>
  )
}

/**
 * Projects-page panel charting daily cache hit-rate for the project
 * — gradient area chart with a {@link TARGET_HIT_RATE} reference
 * line, mirroring the main page `CacheEfficiencyCard`. Composes the
 * Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function ProjectCacheCard(
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
  const query = useProjectCache(hash, range)
  const { data } = query

  const daily = (data?.daily ?? []) as CacheDailyRow[]
  const totalCached = daily.reduce((sum, row) => sum + row.cache_read, 0)
  const overall = data?.overall_hit_rate ?? 0
  const subtitle = data
    ? `${fmtBigInt(totalCached)} tokens served from cache`
    : undefined
  const actions =
    data !== undefined ? <HitRateActions overall={overall} /> : null

  return (
    <MagpieCard
      id={id}
      title="Cache Hit Rate"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="cache hit rate" />
        )}
      >
        {(loaded: ProjectCacheResponse): React.ReactElement => (
          <ProjectCacheBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
