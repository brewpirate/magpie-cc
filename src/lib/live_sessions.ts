import type { Database } from 'bun:sqlite'

const LIVE_WINDOW_MS = 5 * 60 * 1000

export function getLiveSessions(db: Database): Array<{
  session_id: string
  cwd: string | null
  model: string | null
  title: string | null
  started_at: string | null
  total_tokens: number
  state: string | null
  current_tool: string | null
}> {
  const cutoff = new Date(Date.now() - LIVE_WINDOW_MS).toISOString()
  return db
    .prepare(`
      SELECT s.session_id, s.cwd, s.model, s.title, s.started_at,
             s.total_tokens,
             l.state, l.current_tool
      FROM sessions s
      LEFT JOIN live_session_state l ON l.session_id = s.session_id
      WHERE s.ended_at > ?
         OR l.session_id IS NOT NULL
         OR (s.ended_at IS NULL AND s.synced_at > ?)
      ORDER BY s.started_at DESC
      LIMIT 20
    `)
    .all(cutoff, cutoff) as ReturnType<typeof getLiveSessions>
}

export function getLiveSessionState(
  db: Database,
  sessionId: string,
): {
  state: string | null
  current_tool: string | null
  updated_at: string | null
} | null {
  return db
    .prepare(
      'SELECT state, current_tool, updated_at FROM live_session_state WHERE session_id = ?',
    )
    .get(sessionId) as ReturnType<typeof getLiveSessionState>
}
