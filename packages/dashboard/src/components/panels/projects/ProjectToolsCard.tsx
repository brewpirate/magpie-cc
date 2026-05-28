import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectTools } from '@/hooks/useQueries'
import { fmtDuration, shortenToolName } from '@/lib/format'
import { errorRateTone, latencyTone } from '@/lib/tone'

/** How many tools the card ranks; caps the list to the busiest few so the panel stays scannable. */
const TOP_TOOLS_COUNT = 10

/**
 * Top tools by call count for this project, with p95 latency and error
 * rate per row. Mirrors the main page `ToolLatencyCard` ranking but
 * scoped to a single cwd.
 */
export function ProjectToolsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement {
  const { data, isLoading } = useProjectTools(hash, range)
  if (isLoading) return <SkeletonCard />

  const tools = (data?.tools ?? []).slice(0, TOP_TOOLS_COUNT)
  const totalCalls = tools.reduce((sum, tool) => sum + tool.call_count, 0)
  const maxCalls = tools[0]?.call_count ?? 1
  const top = tools[0]

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Top Tools</CardTitle>
            <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
              {tools.length} ranked
              {top && (
                <>
                  {' '}
                  · top:{' '}
                  <span className="text-foreground">
                    {shortenToolName(top.tool_name)}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {totalCalls.toLocaleString()}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              calls
            </p>
          </div>
        </div>
      </CardHeader>

      {tools.length === 0 ? (
        <EmptyState message="No tool call data" />
      ) : (
        <div className="space-y-1.5">
          {tools.map((tool, index) => (
            <div
              key={tool.tool_name}
              className="rounded-md px-2 py-1 transition-colors hover:bg-muted/40"
            >
              <div className="mb-1 flex items-baseline justify-between gap-2 font-mono text-xs">
                <span
                  className="min-w-0 truncate text-foreground"
                  title={tool.tool_name}
                >
                  {shortenToolName(tool.tool_name)}
                </span>
                <span className="shrink-0 text-foreground tabular-nums">
                  {tool.call_count.toLocaleString()}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full',
                    index === 0 ? 'bg-primary' : 'bg-secondary',
                  )}
                  style={{
                    width: `${((tool.call_count / maxCalls) * 100).toFixed(1)}%`,
                  }}
                />
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 font-mono text-[10px] text-muted-foreground">
                <span className={latencyTone(tool.p95_ms)}>
                  p95 {fmtDuration(tool.p95_ms)}
                </span>
                {tool.error_rate > 0 && (
                  <span className={errorRateTone(tool.error_rate)}>
                    {(tool.error_rate * 100).toFixed(1)}% err
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
