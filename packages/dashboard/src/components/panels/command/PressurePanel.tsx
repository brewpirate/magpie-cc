import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useCompactionCliff, usePressure } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Shows retry exhaustion counts, compaction events, recent API errors,
 * and sessions that hit the compaction cliff multiple times.
 */
export function PressurePanel({ range }: { range: Range }) {
  const { data, isLoading } = usePressure()
  const { data: cliffData } = useCompactionCliff(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        retry_exhaustion_count: number
        retry_threshold: number
        compaction_count: number
        recent_api_errors: Array<{
          event_name: string
          error_message: string
          timestamp: string
          attempt_count: number
        }>
      }
    | undefined
  const cliffSessions = cliffData?.sessions ?? []
  return (
    <Card>
      <CardHeader>
        <CardTitle>System Pressure ({range})</CardTitle>
      </CardHeader>
      <div className="mb-4 grid grid-cols-2 gap-4">
        <div>
          <span className="kicker">Retry exhaustion</span>
          <p
            className={`font-bold font-mono text-2xl ${(d?.retry_exhaustion_count ?? 0) > 0 ? 'text-status-amber' : 'text-foreground'}`}
          >
            {d?.retry_exhaustion_count ?? 0}
            <span className="ml-1 text-muted-foreground text-xs">
              ≥{d?.retry_threshold ?? 10} attempts
            </span>
          </p>
        </div>
        <div>
          <span className="kicker">Compactions</span>
          <p className="font-bold font-mono text-2xl text-foreground">
            {d?.compaction_count ?? 0}
          </p>
        </div>
      </div>
      {(d?.recent_api_errors.length ?? 0) > 0 && (
        <div className="mb-4">
          <p className="kicker mb-2">Recent API errors</p>
          <div className="space-y-1">
            {d?.recent_api_errors.map((e) => (
              <div
                key={`${e.timestamp}-${e.event_name}`}
                className="flex items-start gap-2 text-xs"
              >
                <span className="shrink-0 font-mono text-muted-foreground">
                  {new Date(e.timestamp).toLocaleTimeString()}
                </span>
                <span className="truncate text-status-red">
                  {e.error_message ?? e.event_name}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  ×{e.attempt_count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {cliffSessions.length > 0 && (
        <div>
          <p className="kicker mb-2">Multi-compaction sessions</p>
          <div className="max-h-40 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Session</TableHead>
                  <TableHead className="text-right">×</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Tokens</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cliffSessions.map((s) => (
                  <TableRow key={s.session_id}>
                    <TableCell className="max-w-[120px] truncate font-mono text-muted-foreground">
                      {s.title ?? s.session_id.slice(0, 8)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-status-amber">
                      {s.compaction_count}
                    </TableCell>
                    <TableCell className="text-right font-mono text-muted-foreground">
                      {s.cost_usd != null ? `$${s.cost_usd.toFixed(3)}` : '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono text-muted-foreground">
                      {s.total_tokens != null
                        ? `${(s.total_tokens / 1000).toFixed(0)}k`
                        : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </Card>
  )
}
