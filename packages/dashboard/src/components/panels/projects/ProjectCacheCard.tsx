import type React from 'react'
import { CacheBestWorstRows } from '@/components/cards/CacheBestWorstRows'
import {
  CacheSparkline,
  CacheSparkTooltip,
} from '@/components/charts/CacheSparkline'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { useProjectCardScope } from './useProjectCardScope'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useProjectCache } from '@/hooks/useQueries'
import { fmtBigInt } from '@/lib/format'
import type { ProjectCacheResponse } from '@/lib/schemas'
import { ratioTone } from '@/lib/tone'

/** Shape of one day's cache datapoint plotted on this card's sparkline (date plus the hit-rate and the read/input counts behind it). */
interface CacheDailyRow {
  date: string
  hit_rate: number
  cache_read: number
  total_input: number
}

/**
 * Headline overall-hit-rate block rendered in MagpieCard's actions
 * slot, tone-coded by {@link ratioTone} so the chrome carries the
 * health signal even before the sparkline below renders.
 */
function HitRateActions({ overall }: { overall: number }): React.ReactElement {
  return (
    <div className="text-right">
      <p className={mergeClassNames('text-display', ratioTone(overall))}>
        {Math.round(overall * 100)}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-sans text-muted-foreground text-xs">hit rate</p>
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
      <CacheSparkline
        data={daily}
        className="min-h-panel"
        tooltip={
          <CacheSparkTooltip
            secondary={(row: CacheDailyRow) => ({
              value: row.cache_read,
              label: 'cached',
            })}
          />
        }
      />
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs">
        <CacheBestWorstRows best={best} worst={worst} />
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
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped (#338): hash + range come from the project PageProvider.
  const { hash, range } = useProjectCardScope()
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
      defaultColSpan={6}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="cache hit rate">
        {(loaded: ProjectCacheResponse): React.ReactElement => (
          <ProjectCacheBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
