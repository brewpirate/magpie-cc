import type React from 'react'
import type { StandardRange } from '@/lib/schemas'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useAgentFanout } from '@/hooks/useQueries'
import { shortId } from '@/lib/format'

/**
 * Local alias so the component prop reads as `range: Range`; the shared
 * StandardRange in @helios/core is the source of truth for the preset values.
 */
type Range = StandardRange

/**
 * Lists sessions with the most Agent tool sub-calls for identifying heavy orchestration.
 */
export function AgentFanoutCard({
  range,
}: {
  range: Range
}): React.ReactElement {
  const { data, isLoading } = useAgentFanout(range)
  if (isLoading) return <SkeletonCard />
  const sessions =
    (
      data as
        | {
            sessions: Array<{
              session_id: string
              title: string | null
              agent_calls: number
            }>
          }
        | undefined
    )?.sessions ?? []
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Agent Fanout</CardTitle>
      </CardHeader>
      {sessions.length === 0 ? (
        <EmptyState message="No Agent tool calls" />
      ) : (
        <div className="space-y-2">
          {sessions.map((session) => (
            <div
              key={session.session_id}
              className="flex items-center justify-between gap-2"
            >
              <span className="flex-1 truncate font-mono text-muted-foreground text-xs">
                {session.title ?? (
                  <span className="text-muted-foreground">
                    session:{shortId(session.session_id)}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-mono text-primary text-xs">
                {session.agent_calls} calls
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
