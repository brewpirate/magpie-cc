import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectSubagents } from '@/hooks/useQueries'
import { fmtTokens } from '@/lib/format'
import type { ProjectSubagentTypeRow } from '@/lib/schemas'

/**
 * Subagent invocation breakdown for this project. The headline is total
 * invocations; rows are ranked by count with bars proportional to the
 * top type, plus avg-tokens-per-call as the secondary read.
 */
export function ProjectSubagentsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectSubagents(hash, range)
  if (isLoading) return <SkeletonCard />

  const byType = (data?.by_type ?? []) as ProjectSubagentTypeRow[]
  const totalCount = data?.total_count ?? 0
  const totalTokens = byType.reduce((sum, row) => sum + row.total_tokens, 0)
  const maxCount = byType.reduce((max, row) => Math.max(max, row.count), 1)
  const top = byType[0]

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Subagents</CardTitle>
            <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
              {byType.length} type{byType.length === 1 ? '' : 's'}
              {top && (
                <>
                  {' '}
                  · top:{' '}
                  <span className="text-foreground">{top.agent_type}</span>
                </>
              )}
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {totalCount}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              invocations · {fmtTokens(totalTokens)}
            </p>
          </div>
        </div>
      </CardHeader>

      {byType.length === 0 ? (
        <EmptyState message="No subagent sessions in this range" />
      ) : (
        <div className="space-y-1.5">
          {byType.map((row, index) => (
            <div
              key={row.agent_type}
              className="rounded-md px-2 py-1 transition-colors hover:bg-muted/40"
            >
              <div className="mb-1 flex items-baseline justify-between gap-2 font-mono text-xs">
                <span
                  className="min-w-0 truncate text-foreground"
                  title={row.agent_type}
                >
                  {row.agent_type}
                </span>
                <span className="shrink-0 text-foreground tabular-nums">
                  {row.count}×
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full',
                    index === 0 ? 'bg-primary' : 'bg-secondary',
                  )}
                  style={{
                    width: `${((row.count / maxCount) * 100).toFixed(1)}%`,
                  }}
                />
              </div>
              <div className="mt-1 flex gap-x-3 font-mono text-[10px] text-muted-foreground">
                <span>{fmtTokens(row.avg_tokens)} avg</span>
                <span>{fmtTokens(row.total_tokens)} total</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
