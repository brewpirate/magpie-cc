import type React from 'react'
import type { StandardRange } from '@/lib/schemas'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSessionsByProject } from '@/hooks/useQueries'
import { shortCwd } from '@/lib/format'

/**
 * Local alias so the component prop reads as `range: Range`; the shared
 * StandardRange in @helios/core is the source of truth for the preset values.
 */
type Range = StandardRange

/**
 * Horizontal bar chart of token usage by project directory.
 */
export function ProjectBreakdownCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data, isLoading } = useSessionsByProject(range)
  if (isLoading) return <SkeletonCard />
  const projects = (data?.projects ?? []) as Array<{
    cwd: string
    session_count: number
    effective_tokens: number
  }>
  const totalTokens = projects.reduce(
    (sum, project) => sum + (project.effective_tokens ?? 0),
    0,
  )
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Projects</CardTitle>
      </CardHeader>
      {projects.length === 0 ? (
        <EmptyState message="No sessions" />
      ) : (
        <div className="space-y-2">
          {projects.map((project) => {
            const name = shortCwd(project.cwd)
            const pct =
              totalTokens > 0
                ? Math.round((project.effective_tokens / totalTokens) * 100)
                : 0
            return (
              <div key={project.cwd} className="flex items-center gap-2">
                <span
                  className="flex-1 truncate font-mono text-muted-foreground text-xs"
                  title={project.cwd}
                >
                  {name}
                </span>
                <span className="font-mono text-muted-foreground text-xs">
                  {project.session_count}s
                </span>
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-7 text-right font-mono text-muted-foreground text-xs">
                  {pct}%
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
