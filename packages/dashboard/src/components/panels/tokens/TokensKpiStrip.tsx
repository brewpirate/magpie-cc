import type React from 'react'
import { PanelError } from '@/components/ui/PanelError'
import { Skeleton } from '@/components/ui/Skeleton'
import { Tile } from '@/components/ui/Tile'
import { useTokensSummary } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtCost, fmtTokens, fmtTokensPrecise } from '@/lib/format'

/** Renders the green-up / red-down percent-change pill shown under a KPI tile, comparing the current window to the prior period; returns undefined when there's no prior baseline (division by zero) so the caller falls back to another sublabel. */
function deltaBadge(
  current: number,
  previous: number,
): React.ReactNode | undefined {
  if (previous === 0) return undefined
  const pct = ((current - previous) / previous) * 100
  const isPositive = pct >= 0
  return (
    <span className={isPositive ? 'text-status-green' : 'text-status-red'}>
      {isPositive ? '↑' : '↓'}
      {Math.abs(pct).toFixed(0)}% vs prior period
    </span>
  )
}

/** Top-of-Tokens-page KPI strip — headline totals (tokens, cost, sessions, prompts) for the selected range. */
export function TokensKpiStrip({
  query,
}: {
  query: TokensQuery
}): React.ReactElement | null {
  const { data, isLoading, isError, error } = useTokensSummary(query)

  if (isLoading)
    return (
      <div className="mb-4 grid grid-cols-4 gap-4">
        {(['total', 'effective', 'cost', 'burn'] as const).map((metricId) => (
          <Skeleton key={metricId} className="h-20" />
        ))}
      </div>
    )
  if (isError) return <PanelError error={error} label="summary" />
  if (!data) return null

  /**
   * cache_read_share is the fraction of total_tokens served from cache. NOT a
   * cost-savings number — cache_read still bills at ~10%, which surfaces in
   * cost_usd. Label the tile to match.
   */
  const readShare =
    data.cache_read_share != null
      ? `${(data.cache_read_share * 100).toFixed(0)}% from cache`
      : undefined

  /** Sublabel for the peak-burn tile: the averaging window plus the timestamp of the peak, so the headline tok/min number is anchored to a moment rather than read as a steady rate. */
  const peakSub = data.peak_burn_rate
    ? `${data.peak_burn_rate.window_minutes}-min avg · ${data.peak_burn_rate.bucketStart}`
    : undefined

  /** The prior-period totals the API returns alongside the current window, used to render the vs-prior delta badges below. */
  const previous = data.previous_period

  return (
    <div className="mb-4 grid grid-cols-4 gap-4">
      <Tile
        label="total tokens"
        value={fmtTokens(data.total_tokens)}
        sublabel={
          previous
            ? (deltaBadge(data.total_tokens, previous.total_tokens) ??
              readShare)
            : readShare
        }
      />
      <Tile
        label="effective tokens"
        value={fmtTokens(data.effective_tokens)}
        sublabel={
          previous
            ? deltaBadge(data.effective_tokens, previous.effective_tokens)
            : undefined
        }
      />
      <Tile
        label="cost"
        value={fmtCost(data.cost_usd)}
        sublabel={
          previous ? deltaBadge(data.cost_usd, previous.cost_usd) : undefined
        }
      />
      <Tile
        label="peak burn"
        value={
          data.peak_burn_rate
            ? `${fmtTokensPrecise(data.peak_burn_rate.tok_per_min)} tok/min`
            : '—'
        }
        sublabel={peakSub}
      />
    </div>
  )
}
