import { LiveSessionStateRowSchema, type Tag } from '@helios/core'
import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { attachTagsToSessions } from './queries/session-tags'

/**
 * A session counts as "live" if its state row was touched within this window.
 * 5 minutes matches the dispatcher's heartbeat cadence — long enough to ride
 * out a missed beat, short enough that a crashed session drops off promptly.
 */
const LIVE_WINDOW_MS = 5 * 60 * 1000

/**
 * The subset of the live-state row the single-session `/state` endpoint
 * returns — just the volatile fields (state, current tool, last update). Picked
 * from the row schema so a column rename propagates instead of drifting.
 */
const LiveSessionStateProjectionSchema = LiveSessionStateRowSchema.pick({
  state: true,
  current_tool: true,
  updated_at: true,
})

/**
 * Shape returned by the live-session SELECT. Mirrors the joined columns
 * exactly — narrower than {@link LiveSessionSchema} (no `tags`, no derived
 * fields), wider than {@link LiveSessionStateRowSchema} (joins in
 * `sessions` + `ops_session_overrides`). The route's
 * `LiveSessionSchema.parse(...)` continues to validate the full response
 * shape *after* {@link attachTagsToSessions} attaches `tags`.
 */
const LiveSessionJoinedRowSchema = z.object({
  session_id: z.string(),
  source: z.string().nullable(),
  cwd: z.string().nullable(),
  git_branch: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  last_event_ts: z.iso.datetime().nullable(),
  total_tokens: z.number().int(),
  effective_tokens: z.number().int(),
  cost_usd: z.number().nullable(),
  error_count: z.number().int(),
  stop_reason: z.string().nullable(),
  title: z.string().nullable(),
  user_title: z.string().nullable(),
  // Lineage columns carried straight from `sessions`. The route re-parses the
  // response with `LiveSessionSchema`, which requires these as `.nullable()`
  // (string|null) — a missing column would arrive as `undefined` and fail
  // that parse, so they must be SELECTed here even though the live card
  // doesn't render them yet.
  forked_from_session_id: z.string().nullable(),
  forked_from_message_uuid: z.string().nullable(),
  state: z.string().nullable(),
  current_tool: z.string().nullable(),
})
type LiveSessionJoinedRow = z.infer<typeof LiveSessionJoinedRowSchema>

/**
 * Returns the rows that match the live-session window. Rows are validated
 * at the DB boundary via {@link LiveSessionJoinedRowSchema}; the route's
 * `LiveSessionSchema.parse(...)` then re-validates the full shape after
 * {@link attachTagsToSessions} attaches the `tags` array (issue #113).
 *
 * `live_session_state` provides the live-only fields (`state`,
 * `current_tool`); the override and tag tables are LEFT-joined in.
 */
export function getLiveSessions(
  db: SqliteAdapter,
): (LiveSessionJoinedRow & { tags: Tag[] })[] {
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
  const findLiveSessions = defineQuery({
    db,
    params: z.object({ cutoff: z.string() }),
    result: LiveSessionJoinedRowSchema,
    sql: `
      SELECT s.session_id, s.source, s.cwd, s.git_branch, s.model,
             s.started_at, s.ended_at, s.last_event_ts, s.total_tokens, s.effective_tokens,
             s.cost_usd, s.error_count, s.stop_reason, s.title,
             s.forked_from_session_id, s.forked_from_message_uuid,
             o.user_title AS user_title,
             l.state, l.current_tool
      FROM sessions s
      LEFT JOIN live_session_state l ON l.session_id = s.session_id
      LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
      WHERE s.ended_at > $cutoff
         OR l.session_id IS NOT NULL
         OR (s.ended_at IS NULL AND s.synced_at > $cutoff)
      ORDER BY s.started_at DESC
      LIMIT 20
    `,
  })
  const raw = findLiveSessions.all({ cutoff })
  return attachTagsToSessions(db, raw)
}

/**
 * Returns the most recent `state` + `current_tool` heartbeat for a session,
 * or both `null` when no heartbeat exists. Read by the dashboard's per-
 * session header to show "running tool X" without polling the full
 * conversation stream.
 */
export function getLiveSessionState(
  db: SqliteAdapter,
  sessionId: string,
): {
  state: string | null
  current_tool: string | null
  updated_at: string
} | null {
  const findLiveSessionState = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: LiveSessionStateProjectionSchema,
    sql: 'SELECT state, current_tool, updated_at FROM live_session_state WHERE session_id = $session_id',
  })
  return findLiveSessionState.one({ session_id: sessionId })
}
