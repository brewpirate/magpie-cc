import type { Session } from '@helios/core'

/**
 * Three-state model for a Claude session as it appears in the terminal
 * strip. `starting` is the pre-load state (placeholder POST hasn't landed
 * yet, or the dashboard is offline). `provisioned` is the row-exists-but-
 * no-events-yet state introduced by issue #155's launch-time POST.
 * `running` and `ended` use the unambiguous fields established by #154:
 * `last_event_ts` (MAX of event timestamps) advances per event, while
 * `ended_at` is set only by true end signals (today only `claude -p`
 * `type:'result'` events).
 */
export type TerminalSessionStatus =
  | 'starting'
  | 'provisioned'
  | 'running'
  | 'ended'

/**
 * Derive the terminal strip's status from the parsed session row.
 *
 * Single-arg signature is deliberate: under TanStack Query with
 * `retry: false`, a 404 collapses to `data: undefined → session === null`,
 * so the original `isLoading | isError | hasParseFailure` trio is fully
 * covered by the null branch. No vestigial params.
 */
export function deriveTerminalSessionStatus(
  session: Session | null,
): TerminalSessionStatus {
  if (session === null) return 'starting'
  if (session.ended_at !== null) return 'ended'
  if (session.last_event_ts === null) return 'provisioned'
  return 'running'
}
