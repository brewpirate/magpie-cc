import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import { useAgentFanout } from '@/hooks/useQueries'
import { shortId } from '@/lib/format'
import type { AgentFanoutResponse } from '@/lib/schemas'

/** Body of the loaded card: per-session agent-call counts. */
function AgentFanoutBody({
  data,
}: {
  data: AgentFanoutResponse
}): React.ReactElement {
  const sessions = data.sessions ?? []
  if (sessions.length === 0) {
    return <EmptyState message="No Agent tool calls" />
  }
  return (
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
  )
}

/**
 * Lists sessions with the most Agent tool sub-calls for identifying
 * heavy orchestration. Composes the Magpie card system:
 * {@link MagpieCard} owns chrome, {@link MagpieQueryCard} owns
 * lifecycle.
 */
export function AgentFanoutCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Active window from page context (uniform card-library signature,
  // #338 Slice 1) — the card always renders inside a <PageProvider>.
  const { range } = usePageContext()
  // `useAgentFanout` now returns a typed `UseQueryResult<AgentFanoutResponse, Error>`
  // — `api.agentFanout` parses against `AgentFanoutResponseSchema` at the
  // API boundary (per `zod-schemas.md`) so the body's render-prop sees
  // typed data without a cast.
  const query = useAgentFanout(range)

  return (
    <MagpieCard id={id} title="Agent Fanout" defaultRowSpan={4} {...gridProps}>
      <MagpieQueryCard query={query} errorLabel="agent fanout">
        {(loaded: AgentFanoutResponse): React.ReactElement => (
          <AgentFanoutBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
