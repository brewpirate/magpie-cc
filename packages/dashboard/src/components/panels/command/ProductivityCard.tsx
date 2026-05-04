import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useProductivity } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Displays commit, PR, and lines-of-code counts from OTEL productivity metrics.
 */
export function ProductivityCard({ range }: { range: Range }) {
  const { data, isLoading } = useProductivity(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        totals: Record<string, number>
        daily: Array<{ date: string; metric_name: string; total: number }>
      }
    | undefined
  const commits = d?.totals['claude_code.commit.count'] ?? 0
  const prs = d?.totals['claude_code.pull_request.count'] ?? 0
  const lines = d?.totals['claude_code.lines_of_code.count'] ?? 0
  const allZero = commits === 0 && prs === 0 && lines === 0
  if (allZero)
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle>Productivity</CardTitle>
        </CardHeader>
        <EmptyState
          message="No productivity data"
          detail="Enable OTEL to track commits and PRs."
        />
      </Card>
    )
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Productivity</CardTitle>
      </CardHeader>
      <div className="grid grid-cols-3 gap-3">
        {[
          ['Commits', commits, 'text-status-green'],
          ['PRs', prs, 'text-accent'],
          ['Lines', lines, 'text-accent-purple'],
        ].map(([l, v, c]) => (
          <div key={l as string} className="flex flex-col">
            <span className="kicker">{l}</span>
            <span className={`font-bold font-mono text-2xl ${c}`}>{v}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}
