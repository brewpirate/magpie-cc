import type { Database } from 'bun:sqlite'
import { randomUUID } from 'crypto'
import { createLogger } from '@helios/core'
import { execWrite } from 'zqlite'

const logger = createLogger('heartbeat')

const DECISION_RE = /^DECISION:\s*(.+)$/
const INBOX_RE = /^INBOX:\s*(.+)$/

export function processHeartbeatLine(
  db: Database,
  sessionId: string,
  line: string,
): void {
  // Skip lines that are inside fenced code blocks — simple toggle tracker is
  // handled by the caller (dispatcher) which passes only non-fence lines.
  const dm = DECISION_RE.exec(line.trim())
  if (dm) {
    const prompt = (dm[1] ?? '').trim()
    execWrite(db, () => {
      const result = db
        .prepare(`
        INSERT OR IGNORE INTO ops_decisions (decision_id, session_id, prompt, status, created_at)
        VALUES (?, ?, ?, 'pending', ?)
      `)
        .run(randomUUID(), sessionId, prompt, new Date().toISOString())
      if (result.changes > 0) {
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
      const result = db
        .prepare(`
        INSERT OR IGNORE INTO ops_inbox (message_id, session_id, body, read, created_at)
        VALUES (?, ?, ?, 0, ?)
      `)
        .run(randomUUID(), sessionId, body, new Date().toISOString())
      if (result.changes > 0) {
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
