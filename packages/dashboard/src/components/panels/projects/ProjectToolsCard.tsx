import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectTools } from '@/hooks/useQueries'

function fmtMs(ms: number | null): string {
  if (ms === null) return '—'
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.round(ms)}ms`
}

function fmtPct(rate: number): string {
  return `${(rate * 100).toFixed(0)}%`
}

/**
 * Top tools by call count for a project, with P95 latency and error rate.
 * Limited to 10 rows in the display; the server returns up to 20.
 */
export function ProjectToolsCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectTools(hash, range)

  if (isLoading) return <SkeletonCard />

  const tools = (data?.tools ?? []).slice(0, 10)

  const maxCallCount = tools.length > 0 ? (tools[0]?.call_count ?? 1) : 1

  return (
    <Card>
      <CardHeader>
        <CardTitle>Top Tools</CardTitle>
      </CardHeader>
      {tools.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground text-xs">
          No tool call data
        </p>
      ) : (
        <div className="space-y-2">
          {tools.map((tool) => (
            <div key={tool.tool_name} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-foreground">
                  {tool.tool_name}
                </span>
                <div className="flex gap-3 text-muted-foreground">
                  <span>{tool.call_count.toLocaleString()} calls</span>
                  <span>p95 {fmtMs(tool.p95_ms)}</span>
                  {tool.error_rate > 0 && (
                    <span className="text-status-red">
                      {fmtPct(tool.error_rate)} err
                    </span>
                  )}
                </div>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary/60"
                  style={{
                    width: `${(tool.call_count / maxCallCount) * 100}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
