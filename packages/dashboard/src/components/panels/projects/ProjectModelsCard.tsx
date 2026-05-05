import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectModels } from '@/hooks/useQueries'

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`
  return String(n)
}

function fmtCost(n: number): string {
  return `$${n.toFixed(3)}`
}

/** Model breakdown for a project: token share and cost per model. */
export function ProjectModelsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectModels(hash, range)

  if (isLoading) return <SkeletonCard />

  const models = data?.models ?? []
  const totalTokens = models.reduce((sum, m) => sum + m.effective_tokens, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Models</CardTitle>
      </CardHeader>
      {models.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground text-xs">
          No data
        </p>
      ) : (
        <div className="space-y-3">
          {models.map((model) => {
            const sharePct =
              totalTokens > 0
                ? ((model.effective_tokens / totalTokens) * 100).toFixed(0)
                : '0'
            return (
              <div key={model.model} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-foreground">
                    {model.model}
                  </span>
                  <div className="flex gap-2 text-muted-foreground">
                    <span>{fmtTokens(model.effective_tokens)} tok</span>
                    <span>{fmtCost(model.cost_usd)}</span>
                    <span className="text-primary">{sharePct}%</span>
                  </div>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary/60"
                    style={{ width: `${sharePct}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
