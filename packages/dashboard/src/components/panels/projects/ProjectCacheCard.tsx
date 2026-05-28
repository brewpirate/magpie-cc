import type React from 'react'
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectCache } from '@/hooks/useQueries'
import { fmtBigInt, formatShortDate } from '@/lib/format'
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
 * Daily cache hit-rate for a single project — gradient area chart with a
 * 70% target reference line, mirroring the main page `CacheEfficiencyCard`.
 */
export function ProjectCacheCard({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectCache(hash, range)
  if (isLoading) return <SkeletonCard />

  const daily = (data?.daily ?? []) as CacheDailyRow[]
  const overall = data?.overall_hit_rate ?? 0
  const totalCached = daily.reduce((sum, row) => sum + row.cache_read, 0)
  const best =
    daily.length > 0
      ? daily.reduce((max, row) => (row.hit_rate > max.hit_rate ? row : max))
      : null
  const worst =
    daily.length > 0
      ? daily.reduce((min, row) => (row.hit_rate < min.hit_rate ? row : min))
      : null

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Cache Hit Rate</CardTitle>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {fmtBigInt(totalCached)} tokens served from cache
            </p>
          </div>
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
        </div>
      </CardHeader>

      {daily.length === 0 ? (
        <EmptyState message="No cache data in this range" />
      ) : (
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
          {best && worst && (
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
          )}
        </>
      )}
    </Card>
  )
}
