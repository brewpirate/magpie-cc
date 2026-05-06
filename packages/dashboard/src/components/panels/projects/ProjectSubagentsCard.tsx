import type { ProjectSubagentTypeRow } from '@/lib/schemas'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectSubagents } from '@/hooks/useQueries'

function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`
  return String(value)
}

/**
 * Subagent invocation breakdown for this project. Shows which agent types
 * this project leans on most heavily, and how token-hungry each type is —
 * useful for understanding multi-agent cost structure and delegation patterns.
 */
export function ProjectSubagentsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectSubagents(hash, range)

  if (isLoading) return <SkeletonCard />

  const byType = data?.by_type ?? []
  const totalCount = data?.total_count ?? 0

  if (byType.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Subagents</CardTitle>
        </CardHeader>
        <p className="py-6 text-center text-muted-foreground text-xs">
          No subagent sessions in this range
        </p>
      </Card>
    )
  }

  const maxCount = Math.max(
    ...byType.map((row: ProjectSubagentTypeRow) => row.count),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Subagents</CardTitle>
        <span className="text-muted-foreground text-xs">
          {totalCount} total invocations
        </span>
      </CardHeader>
      <div className="space-y-2 pt-2">
        {byType.map((row: ProjectSubagentTypeRow) => (
          <div key={row.agent_type} className="space-y-0.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-foreground truncate max-w-48">
                {row.agent_type}
              </span>
              <span className="text-muted-foreground shrink-0 pl-2">
                {row.count}× · {formatTokens(row.avg_tokens)} avg
              </span>
            </div>
            <div className="h-1 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${(row.count / maxCount) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}
