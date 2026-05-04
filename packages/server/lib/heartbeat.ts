import type { Database } from 'bun:sqlite'
import { randomUUID } from 'crypto'
import { execWrite } from '../db'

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
    const [, dmContent] = dm
    if (!dmContent) return
    const prompt = dmContent.trim()
    execWrite(db, () => {
      db.prepare(`
        INSERT OR IGNORE INTO ops_decisions (decision_id, session_id, prompt, status, created_at)
        VALUES (?, ?, ?, 'pending', ?)
      `).run(randomUUID(), sessionId, prompt, new Date().toISOString())
    })
    return
  }

  const im = INBOX_RE.exec(line.trim())
  if (im) {
    const [, imContent] = im
    if (!imContent) return
    const body = imContent.trim()
    execWrite(db, () => {
      db.prepare(`
        INSERT OR IGNORE INTO ops_inbox (message_id, session_id, body, read, created_at)
        VALUES (?, ?, ?, 0, ?)
      `).run(randomUUID(), sessionId, body, new Date().toISOString())
    })
  }
}
