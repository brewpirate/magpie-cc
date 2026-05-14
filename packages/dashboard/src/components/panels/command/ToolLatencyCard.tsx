import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { cn } from '@/components/ui/utils'
import { useToolLatency } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Table of p50/p95/max latency and error rates per tool call, sorted by usage.
 */
export function ToolLatencyCard({
  range,
  className,
}: {
  range: Range
  className?: string
}) {
  const { data, isLoading } = useToolLatency({ range })
  if (isLoading) return <SkeletonCard />
  const tools = data?.tools ?? []
  return (
    <Card className={cn('h-full', className)}>
      <CardHeader>
        <CardTitle>Tool Latency</CardTitle>
      </CardHeader>
      {tools.length === 0 ? (
        <EmptyState message="No tool call data yet" />
      ) : (
        <Table className="max-h-56">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Tool</TableHead>
              <TableHead className="text-right">p50</TableHead>
              <TableHead className="text-right">p95</TableHead>
              <TableHead className="text-right">max</TableHead>
              <TableHead className="text-right">err%</TableHead>
              <TableHead className="text-right">N</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tools.map((t) => {
              const p95Val = t.p95_ms ?? 0
              let p95Color = 'text-foreground'
              if (p95Val >= 10000) p95Color = 'text-status-red'
              else if (p95Val < 500) p95Color = 'text-status-green'
              return (
                <TableRow key={t.tool_name}>
                  <TableCell className="pr-4 font-mono text-muted-foreground">
                    {t.tool_name}
                  </TableCell>
                  <TableCell className="text-right font-mono text-foreground">
                    {t.p50_ms != null ? `${t.p50_ms}ms` : '—'}
                  </TableCell>
                  <TableCell className={`text-right font-mono ${p95Color}`}>
                    {t.p95_ms != null ? `${t.p95_ms}ms` : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">
                    {t.max_ms != null ? `${t.max_ms}ms` : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">
                    {Math.round(t.error_rate * 100)}%
                  </TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">
                    {t.call_count}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </Card>
  )
}
