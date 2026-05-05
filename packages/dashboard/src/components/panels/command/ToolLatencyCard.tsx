import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useToolLatency } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Table of p50/p95/max latency and error rates per tool call, sorted by usage.
 */
export function ToolLatencyCard({ range }: { range: Range }) {
  const { data, isLoading } = useToolLatency(range)
  if (isLoading) return <SkeletonCard />
  const tools = data?.tools ?? []
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Tool Latency</CardTitle>
      </CardHeader>
      {tools.length === 0 ? (
        <EmptyState message="No tool call data yet" />
      ) : (
        <div className="max-h-56 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-border border-b text-muted-foreground">
                <th className="pb-2 text-left font-mono">Tool</th>
                <th className="pb-2 text-right font-mono">p50</th>
                <th className="pb-2 text-right font-mono">p95</th>
                <th className="pb-2 text-right font-mono">max</th>
                <th className="pb-2 text-right font-mono">err%</th>
                <th className="pb-2 text-right font-mono">N</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((t) => {
                const p95Val = t.p95_ms ?? 0
                let p95Color = 'text-foreground'
                if (p95Val >= 10000) p95Color = 'text-status-red'
                else if (p95Val < 500) p95Color = 'text-status-green'
                return (
                  <tr
                    key={t.tool_name}
                    className="border-border/50 border-b hover:bg-muted/50"
                  >
                    <td className="py-1.5 pr-4 font-mono text-muted-foreground">
                      {t.tool_name}
                    </td>
                    <td className="text-right font-mono text-foreground">
                      {t.p50_ms != null ? `${t.p50_ms}ms` : '—'}
                    </td>
                    <td className={`text-right font-mono ${p95Color}`}>
                      {t.p95_ms != null ? `${t.p95_ms}ms` : '—'}
                    </td>
                    <td className="text-right font-mono text-muted-foreground">
                      {t.max_ms != null ? `${t.max_ms}ms` : '—'}
                    </td>
                    <td className="text-right font-mono text-muted-foreground">
                      {Math.round(t.error_rate * 100)}%
                    </td>
                    <td className="text-right font-mono text-muted-foreground">
                      {t.call_count}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
