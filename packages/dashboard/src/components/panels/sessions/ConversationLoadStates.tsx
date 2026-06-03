import { errorMessage } from '@magpie/core'
import type React from 'react'

/**
 * The loading / error / empty placeholder states shared by the two
 * session-conversation pages — the overview (`$id`) and the full event
 * firehose (`$id_.events`). Both drive the same `useSessionConversation`
 * query and rendered byte-identical "Loading conversation…" and
 * "Failed to load: …" blocks (flagged structural clone `dup:732e1b3f`); only
 * the empty-state wording differs between the two, so it is injected via
 * `emptyMessage`. The loaded (`events.length > 0`) branch stays with each page
 * because the two render entirely different content once events are present.
 *
 * @param isLoading - True while the conversation query is in flight.
 * @param error - The query error if any; rendered via {@link errorMessage}.
 *   A falsy value renders no error row.
 * @param isEmpty - True when the query resolved but the session has no events.
 * @param emptyMessage - The empty-state wording, which differs per page.
 */
export function ConversationLoadStates({
  isLoading,
  error,
  isEmpty,
  emptyMessage,
}: {
  isLoading: boolean
  error: unknown
  isEmpty: boolean
  emptyMessage: string
}): React.ReactElement {
  return (
    <>
      {isLoading && (
        <div className="font-mono text-muted-foreground text-sm">
          Loading conversation…
        </div>
      )}
      {error ? (
        <div className="font-mono text-sm text-status-red">
          Failed to load: {errorMessage(error)}
        </div>
      ) : null}
      {isEmpty && (
        <div className="font-mono text-muted-foreground text-sm">
          {emptyMessage}
        </div>
      )}
    </>
  )
}
