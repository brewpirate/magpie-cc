import type { ProjectToolErrorRow } from '@/lib/schemas'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectToolErrors } from '@/hooks/useQueries'

function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

/**
 * Tools ranked by error count for this project. Complements the call-volume
 * ranking in ProjectToolsCard — a rarely-used tool with high error rate
 * would be buried there but surfaces prominently here.
 */
export function ProjectToolErrorsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectToolErrors(hash, range)

  if (isLoading) return <SkeletonCard />

  const tools = data?.tools ?? []

  if (tools.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Tool Errors</CardTitle>
        </CardHeader>
        <p className="py-6 text-center text-muted-foreground text-xs">
          No tool errors in this range
        </p>
      </Card>
    )
  }

  const maxErrors = Math.max(
    ...tools.map((tool: ProjectToolErrorRow) => tool.error_count),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tool Errors</CardTitle>
        <span className="text-muted-foreground text-xs">
          {tools.length} tools with errors
        </span>
      </CardHeader>
      <div className="space-y-2 pt-2">
        {tools.map((tool: ProjectToolErrorRow) => (
          <div key={tool.tool_name} className="space-y-0.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-foreground truncate max-w-48">
                {tool.tool_name}
              </span>
              <span className="text-muted-foreground shrink-0 pl-2">
                {tool.error_count} err · {formatPercent(tool.error_rate)} ·{' '}
                {tool.total_calls} calls
              </span>
            </div>
            <div className="h-1 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-status-red"
                style={{ width: `${(tool.error_count / maxErrors) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}
