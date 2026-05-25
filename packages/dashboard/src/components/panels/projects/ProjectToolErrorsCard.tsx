import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectToolErrors } from '@/hooks/useQueries'
import { shortenToolName } from '@/lib/format'
import type { ProjectToolErrorRow } from '@/lib/schemas'
import { errorRateTone } from '@/lib/tone'

/**
 * Tools ranked by error count for this project. A rarely-used tool with a
 * high error rate is buried in the call-volume ranking — here it surfaces.
 * Bars are normalised to the worst offender; the rate is tone-coded.
 */
export function ProjectToolErrorsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectToolErrors(hash, range)
  if (isLoading) return <SkeletonCard />

  const tools = (data?.tools ?? []) as ProjectToolErrorRow[]
  const totalErrors = tools.reduce((sum, tool) => sum + tool.error_count, 0)
  const totalCalls = tools.reduce((sum, tool) => sum + tool.total_calls, 0)
  const overallRate = totalCalls > 0 ? totalErrors / totalCalls : 0
  const maxErrors = tools.reduce(
    (max, tool) => Math.max(max, tool.error_count),
    1,
  )

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Tool Errors</CardTitle>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {tools.length} tool{tools.length === 1 ? '' : 's'} with errors ·{' '}
              {totalCalls.toLocaleString()} calls
            </p>
          </div>
          <div className="text-right">
            <p
              className={cn(
                'font-bold font-mono text-3xl tabular-nums leading-none',
                errorRateTone(overallRate, 'text-status-green'),
              )}
            >
              {totalErrors}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              errors · {(overallRate * 100).toFixed(1)}%
            </p>
          </div>
        </div>
      </CardHeader>

      {tools.length === 0 ? (
        <EmptyState message="No tool errors in this range" />
      ) : (
        <div className="space-y-2">
          {tools.map((tool) => (
            <div key={tool.tool_name} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
                <span
                  className="min-w-0 truncate text-foreground"
                  title={tool.tool_name}
                >
                  {shortenToolName(tool.tool_name)}
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="text-foreground">{tool.error_count}</span>
                  <span
                    className={cn(
                      'ml-2',
                      errorRateTone(tool.error_rate, 'text-muted-foreground'),
                    )}
                  >
                    {(tool.error_rate * 100).toFixed(1)}%
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-status-red/70"
                  style={{
                    width: `${((tool.error_count / maxErrors) * 100).toFixed(1)}%`,
                  }}
                />
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {tool.total_calls.toLocaleString()} calls
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
