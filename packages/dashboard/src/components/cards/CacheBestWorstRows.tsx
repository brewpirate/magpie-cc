import type React from 'react'
import { formatShortDate } from '@/lib/format'

/**
 * Minimal shape needed to render one best/worst cell: a day's fractional
 * cache hit rate and the date it occurred. Both cache cards reduce their
 * `daily` rows down to the highest and lowest such day.
 */
interface HitRateDay {
  hit_rate: number
  date: string
}

/**
 * The "Best" and "Worst" cache-hit-rate rows shared by CacheEfficiencyCard
 * (main metrics page) and ProjectCacheCard (project panel). Each renders the
 * highest and lowest hit-rate day in range — percentage plus date — beneath
 * the cache sparkline.
 *
 * Only the two rows are shared here, not the surrounding grid wrapper: the
 * two call sites size their grid differently (container-query columns and
 * `text-xs` on the metrics card, fixed two columns and `text-[10px]` on the
 * project panel), so each keeps its own wrapper `<div>` and drops these rows
 * inside. That keeps the per-card styling exact while removing the duplicated
 * row markup that the structural-duplication gate flagged.
 *
 * @param best - The highest-hit-rate day in the range
 * @param worst - The lowest-hit-rate day in the range
 */
export function CacheBestWorstRows({
  best,
  worst,
}: {
  best: HitRateDay
  worst: HitRateDay
}): React.ReactElement {
  return (
    <>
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
    </>
  )
}
