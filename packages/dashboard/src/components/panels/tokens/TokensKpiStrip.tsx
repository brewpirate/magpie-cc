import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { Tile } from '@/components/ui/Tile'
import { useTokensSummary } from '@/hooks/useQueries'
import type { TokensSummaryResponse } from '@/lib/api'
import { fmtCost, fmtTokens, fmtTokensPrecise } from '@/lib/format'
import { useTokensQuery } from './useTokensQuery'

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

/** Body of the loaded card: the four headline-total tiles. */
function TokensKpiBody({
  data,
}: {
  data: TokensSummaryResponse
}): React.ReactElement {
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
    <div className="grid @lg/card:grid-cols-4 grid-cols-2 gap-4">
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

/**
 * Top-of-Tokens-page KPI strip — headline totals (tokens, cost, effective,
 * peak burn) for the selected range. Composes the Magpie card system so it can
 * live in the registry-driven `/tokens` grid alongside the chart cards: the
 * four-tile strip becomes a single full-width card's body. Reads the active
 * window from {@link useTokensQuery} (page context), not a prop — the uniform
 * card-library signature (#338).
 */
export function TokensKpiStrip(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const tokensQuery = useTokensQuery()
  const query = useTokensSummary(tokensQuery)

  return (
    <MagpieCard
      id={id}
      title="Token KPIs"
      subtitle="Headline totals, cost, and peak burn for the selected window."
      defaultColSpan={12}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="summary">
        {(loaded: TokensSummaryResponse): React.ReactElement => (
          <TokensKpiBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
