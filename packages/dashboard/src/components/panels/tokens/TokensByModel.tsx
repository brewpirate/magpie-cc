import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensByModel } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtCost, fmtTokens } from '@/lib/format'

function fmtCostPerEffectiveToken(
  costUsd: number | null,
  effectiveTokens: number,
): string {
  if (costUsd == null || effectiveTokens === 0) return '—'
  const microCost = (costUsd / effectiveTokens) * 1_000_000
  return `$${microCost.toFixed(2)}/Mtok`
}

function fmtOutputDensityPct(density: number | null): string {
  if (density == null) return '—'
  return `${Math.round(density * 100)}% out`
}

export function TokensByModel({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensByModel(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="by model" />
  if (!data || data.models.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>By model</CardTitle>
        </CardHeader>
        <p className="py-2 text-muted-foreground text-xs">No data</p>
      </Card>
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>By model</CardTitle>
      </CardHeader>
      <div className="space-y-2">
        {data.models.map((m) => (
          <div key={m.model} className="text-xs">
            <div className="mb-1 flex justify-between">
              <span className="font-mono text-foreground">{m.model}</span>
              <span className="font-mono text-muted-foreground">
                {fmtTokens(m.effective_tokens)} · {fmtCost(m.cost_usd)} ·{' '}
                {fmtCostPerEffectiveToken(m.cost_usd, m.effective_tokens)} ·{' '}
                {fmtOutputDensityPct(m.avg_output_density)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded bg-muted">
              <div
                className="h-full bg-primary"
                style={{ width: `${(m.share * 100).toFixed(1)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}
