import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensByModel } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

function fmtCost(n: number | null): string {
  if (n == null) return '—'
  if (n >= 100) return `$${n.toFixed(0)}`
  return `$${n.toFixed(2)}`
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
                {fmtToks(m.effective_tokens)} · {fmtCost(m.cost_usd)}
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
