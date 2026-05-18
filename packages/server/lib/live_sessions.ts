import type { Database } from 'bun:sqlite'
import { LiveSessionStateRowSchema } from '@helios/core'
import { attachTagsToSessions } from './queries/session-tags'

const LIVE_WINDOW_MS = 5 * 60 * 1000

const LiveSessionStateProjectionSchema = LiveSessionStateRowSchema.pick({
  state: true,
  current_tool: true,
  updated_at: true,
})

/**
 * Returns the rows that match the live-session window. Rows are returned as
 * `unknown[]` because validation lives at the route boundary — every caller
 * must run the result through `LiveSessionSchema.array().parse(...)` (or a
 * narrower schema) before using the data. A typed return here would be a
 * lie: nothing in this function checks the row shape.
 *
 * The user-title overlay and tags array are attached here (issue #113) so
 * the resulting rows satisfy `LiveSessionSchema` without route-level
 * stitching. `live_session_state` provides the live-only fields (`state`,
 * `current_tool`); the override and tag tables are LEFT-joined in.
 */
export function getLiveSessions(db: Database): unknown[] {
  const cutoff = new Date(Date.now() - LIVE_WINDOW_MS).toISOString()
  // The three-OR WHERE clause is intentionally kept after issue #154.
  // Each clause covers one state under the new ended_at semantics:
  //   1. `s.ended_at > cutoff` — recent `claude -p` ends (ended_at is now
  //      only set by `type:'result'` events)
  //   2. `l.session_id IS NOT NULL` — live heartbeat reported by the dashboard
  //   3. `s.ended_at IS NULL AND s.synced_at > cutoff` — recent interactive
  //      activity (the dominant path for live sessions post-#154)
  // No overlap, no gaps. Further simplification waits for P2/P3 (#155/#156)
  // once the live-state model is finalised.
  const raw = db
    .prepare(`
      SELECT s.session_id, s.source, s.cwd, s.git_branch, s.model,
             s.started_at, s.ended_at, s.last_event_ts, s.total_tokens, s.effective_tokens,
             s.cost_usd, s.error_count, s.stop_reason, s.title,
             o.user_title AS user_title,
             l.state, l.current_tool
      FROM sessions s
      LEFT JOIN live_session_state l ON l.session_id = s.session_id
      LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
      WHERE s.ended_at > ?
         OR l.session_id IS NOT NULL
         OR (s.ended_at IS NULL AND s.synced_at > ?)
      ORDER BY s.started_at DESC
      LIMIT 20
    `)
    .all(cutoff, cutoff) as Array<{ session_id: string }>
  return attachTagsToSessions(db, raw)
}

export function getLiveSessionState(
  db: Database,
  sessionId: string,
): {
  state: string | null
  current_tool: string | null
  updated_at: string
} | null {
  const raw = db
    .prepare(
      'SELECT state, current_tool, updated_at FROM live_session_state WHERE session_id = ?',
    )
    .get(sessionId)
  if (!raw) return null
  return LiveSessionStateProjectionSchema.parse(raw)
}
