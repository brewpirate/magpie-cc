import { createLogger, nowIso, randomUUIDv7 } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'

/** Module logger for heartbeat-line processing. */
const logger = createLogger('heartbeat')

/**
 * Matches a `DECISION: <question>` heartbeat line, capturing the question text
 * that gets surfaced as a human-in-the-loop decision row.
 */
const DECISION_RE = /^DECISION:\s*(.+)$/
/**
 * Matches an `INBOX: <message>` heartbeat line, capturing the operator-visible
 * message text recorded in ops_inbox.
 */
const INBOX_RE = /^INBOX:\s*(.+)$/

/**
 * Parses one heartbeat-output line from a running task and dispatches
 * side effects. `DECISION:` lines surface a human-in-the-loop question
 * into `ops_decisions`; `INBOX:` lines record an operator-visible message
 * in `ops_inbox`. Other lines are ignored — the heartbeat protocol is
 * line-based and additive.
 */
export function processHeartbeatLine(
  db: SqliteAdapter,
  sessionId: string,
  line: string,
): void {
  // INSERT OR IGNORE + RETURNING is the existing-API answer to "did we
  // actually insert?" — `.all()` returns the inserted row or empty array
  // on IGNORE. Same shape as `dispatcher-reconcile.ts`'s
  // UPDATE…RETURNING pattern. SQLite has supported RETURNING since 3.35.
  const insertDecisionIfNew = defineQuery({
    db,
    params: z.object({
      decision_id: z.string(),
      session_id: z.string(),
      prompt: z.string(),
      created_at: z.iso.datetime(),
    }),
    result: z.object({ decision_id: z.string() }),
    sql: `INSERT OR IGNORE INTO ops_decisions (decision_id, session_id, prompt, status, created_at)
          VALUES ($decision_id, $session_id, $prompt, 'pending', $created_at)
          RETURNING decision_id`,
  })

  const insertInboxIfNew = defineQuery({
    db,
    params: z.object({
      message_id: z.string(),
      session_id: z.string(),
      body: z.string(),
      created_at: z.iso.datetime(),
    }),
    result: z.object({ message_id: z.string() }),
    sql: `INSERT OR IGNORE INTO ops_inbox (message_id, session_id, body, read, created_at)
          VALUES ($message_id, $session_id, $body, 0, $created_at)
          RETURNING message_id`,
  })

  // Skip lines that are inside fenced code blocks — simple toggle tracker is
  // handled by the caller (dispatcher) which passes only non-fence lines.
  const dm = DECISION_RE.exec(line.trim())
  if (dm) {
    const prompt = (dm[1] ?? '').trim()
    execWrite(db, () => {
      const inserted = insertDecisionIfNew.all({
        decision_id: randomUUIDv7(),
        session_id: sessionId,
        prompt,
        created_at: nowIso(),
      })
      if (inserted.length > 0) {
        logger.debug({ sessionId, prompt }, 'heartbeat decision created')
      } else {
        logger.debug(
          { sessionId, prompt },
          'heartbeat decision skipped (duplicate)',
        )
      }
    })
    return
  }

  const im = INBOX_RE.exec(line.trim())
  if (im) {
    const body = (im[1] ?? '').trim()
    execWrite(db, () => {
      const inserted = insertInboxIfNew.all({
        message_id: randomUUIDv7(),
        session_id: sessionId,
        body,
        created_at: nowIso(),
      })
      if (inserted.length > 0) {
        logger.debug({ sessionId, body }, 'heartbeat inbox message created')
      } else {
        logger.debug(
          { sessionId, body },
          'heartbeat inbox message skipped (duplicate)',
        )
      }
    })
  }
}
