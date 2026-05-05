import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useEditDecisions, useEditMisses } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Shows the percentage of Claude's edit proposals that were accepted,
 * plus failure rate from missed edits (requires OTEL).
 */
export function EditAcceptanceCard({ range }: { range: Range }) {
  const { data, isLoading } = useEditDecisions(range)
  const { data: missData } = useEditMisses(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        total: number
        accepted: number
        accept_rate: number | null
        low_sample: boolean
        by_tool: Array<{ tool_name: string; decision: string; count: number }>
      }
    | undefined
  const pct = d?.accept_rate != null ? Math.round(d.accept_rate * 100) : null
  const failRatePct =
    missData?.failure_rate != null ? missData.failure_rate * 100 : null
  let missColor = 'text-muted-foreground'
  if (failRatePct != null && failRatePct > 5) missColor = 'text-status-red'
  else if (failRatePct != null && failRatePct > 1)
    missColor = 'text-status-amber'

  const editBody =
    pct == null ? (
      <EmptyState
        message="No edit decisions yet"
        detail="Enable OTEL to see acceptance data."
      />
    ) : (
      <div>
        <p className="font-bold font-mono text-5xl text-foreground">
          {pct}
          <span className="text-muted-foreground text-xl">%</span>
        </p>
        <p className="mt-1 text-muted-foreground text-xs">
          accepted ({d?.accepted}/{d?.total})
        </p>
        {missData && !missData.low_sample && failRatePct != null && (
          <p className={`mt-2 font-mono text-xs ${missColor}`}>
            failures: {failRatePct.toFixed(1)}% ({missData.failure_count} /{' '}
            {missData.total_edits})
          </p>
        )}
      </div>
    )
  const editContent = d?.low_sample ? (
    <EmptyState
      message="Low sample"
      detail="Need at least 10 tool_decision events."
    />
  ) : (
    editBody
  )
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Edit Acceptance</CardTitle>
      </CardHeader>
      {editContent}
    </Card>
  )
}
