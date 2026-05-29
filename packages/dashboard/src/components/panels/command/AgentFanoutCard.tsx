import type { UseQueryResult } from '@tanstack/react-query'
import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useAgentFanout } from '@/hooks/useQueries'
import { shortId } from '@/lib/format'
import type { StandardRange } from '@/lib/schemas'

/**
 * Local alias so the component prop reads as `range: Range`; the
 * shared StandardRange in @helios/core is the source of truth for
 * the preset values.
 */
type Range = StandardRange

/**
 * Shape of the agent-fanout response. The API surface doesn't expose
 * a shared named schema, so we type the row + envelope locally to
 * keep the body's render-prop typed without polluting the schemas
 * module.
 */
interface AgentFanoutSession {
  session_id: string
  title: string | null
  agent_calls: number
}

/**
 * Envelope returned by `/api/tools/agent-fanout`. The API surface
 * doesn't expose a shared named schema in {@link `@helios/core`} for
 * this endpoint, so the response shape lives locally until a schema
 * lands. The body parses against this type via a cast at the
 * lifecycle boundary.
 */
interface AgentFanoutResponse {
  sessions: AgentFanoutSession[]
}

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
  props: { id: string; range: Range } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, range, ...gridProps } = props
  // The hook's response is typed as `unknown` at the API boundary
  // (no shared schema in @/lib/schemas for this endpoint); we cast
  // through `unknown` to the locally-declared response shape so the
  // lifecycle wrapper's render-prop sees the typed data the body
  // expects. A schemas-side type would let us drop this cast — a
  // follow-up for when this endpoint gets a named schema.
  const query = useAgentFanout(range) as unknown as UseQueryResult<
    AgentFanoutResponse,
    Error
  >

  return (
    <MagpieCard id={id} title="Agent Fanout" {...gridProps}>
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="agent fanout" />
        )}
      >
        {(loaded: AgentFanoutResponse): React.ReactElement => (
          <AgentFanoutBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
