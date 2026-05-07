import type React from 'react'
import { PanelError } from '@/components/ui/PanelError'
import { Skeleton } from '@/components/ui/Skeleton'
import { Tile } from '@/components/ui/Tile'
import { useTokensSummary } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

function fmtCost(n: number): string {
  if (n >= 100) return `$${n.toFixed(0)}`
  return `$${n.toFixed(2)}`
}

function fmtBurn(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K tok/min`
  return `${n} tok/min`
}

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

export function TokensKpiStrip({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensSummary(query)

  if (isLoading)
    return (
      <div className="mb-4 grid grid-cols-4 gap-4">
        {(['total', 'effective', 'cost', 'burn'] as const).map((id) => (
          <Skeleton key={id} className="h-20" />
        ))}
      </div>
    )
  if (isError) return <PanelError error={error} label="summary" />
  if (!data) return null

  // cache_read_share is the fraction of total_tokens served from cache. NOT a
  // cost-savings number — cache_read still bills at ~10%, which surfaces in
  // cost_usd. Label the tile to match.
  const readShare =
    data.cache_read_share != null
      ? `${(data.cache_read_share * 100).toFixed(0)}% from cache`
      : undefined

  const peakSub = data.peak_burn_rate
    ? `${data.peak_burn_rate.window_minutes}-min avg · ${data.peak_burn_rate.ts}`
    : undefined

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
          data.peak_burn_rate ? fmtBurn(data.peak_burn_rate.tok_per_min) : '—'
        }
        sublabel={peakSub}
      />
    </div>
  )
}
