import type React from 'react'
import type { StandardRange } from '@/lib/schemas'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useToolSequences } from '@/hooks/useQueries'
import { shortId } from '@/lib/format'

/**
 * Local alias for the shared {@link StandardRange} time-window union, kept so
 * this card's props read as `range: Range` like the other activity cards
 * without re-importing the longer name at each use site.
 */
type Range = StandardRange

/**
 * Shows the most common tool-to-tool transition pairs and sessions with
 * thrashing (rapid back-and-forth between the same tool pair).
 */
export function ToolSequenceCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data, isLoading } = useToolSequences(range)
  if (isLoading) return <SkeletonCard />
  const transitions = data?.transitions ?? []
  const thrashing = data?.thrashing_sessions ?? []
  const maxCount = transitions[0]?.count ?? 1
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Tool Sequences</CardTitle>
        {data?.low_sample && (
          <Badge color="amber" className="mt-1">
            low sample (&lt;100 calls)
          </Badge>
        )}
      </CardHeader>
      {transitions.length === 0 ? (
        <EmptyState
          message="No tool call data"
          detail="Run Claude Code to see sequences."
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            {transitions.slice(0, 10).map((transition) => (
              <div
                key={`${transition.from}-${transition.to}`}
                className="flex items-center gap-2 text-xs"
              >
                <span className="w-40 shrink-0 truncate font-mono text-muted-foreground">
                  {transition.from}
                  <span className="text-muted-foreground">→</span>
                  {transition.to}
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.round((transition.count / maxCount) * 100)}%`,
                    }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right font-mono text-muted-foreground">
                  {transition.count.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
          {thrashing.length > 0 && (
            <div>
              <p className="kicker mb-1">
                Thrashing sessions ({thrashing.length})
              </p>
              <div className="space-y-1">
                {thrashing.slice(0, 5).map((thrashEntry) => (
                  <div
                    key={`${thrashEntry.session_id}-${thrashEntry.pair}`}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="font-mono text-status-amber">
                      {thrashEntry.pair}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {shortId(thrashEntry.session_id)} ×{thrashEntry.cycles}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
