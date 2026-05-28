import { type Tag, TagSchema } from '@helios/core'
import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'

/**
 * Row shape for the tag→session bridge lookup: a full tag plus the
 * session_id it's attached to, so the grouping step can fan tags out per
 * session. Extends the core TagSchema rather than re-listing its columns.
 */
const SessionTagRowSchema = TagSchema.extend({ session_id: z.string() })

/**
 * Returns new session rows decorated with their `tags` array — the input
 * rows are not mutated. One follow-up query per call regardless of session
 * count — fetches all tag→session links for the page and groups them by
 * session_id in code rather than paying for N+1 round-trips or a CROSS
 * JOIN that duplicates session rows.
 *
 * Rows that have no tags get `[]` rather than `undefined` so the
 * `SessionSchema.array().parse(...)` step at the route boundary doesn't
 * trip on the new required `tags` field.
 *
 * @param db - SQLite handle
 * @param rows - Session rows to decorate; must each have a `session_id` field
 */
export function attachTagsToSessions<T extends { session_id: string }>(
  db: SqliteAdapter,
  rows: T[],
): (T & { tags: Tag[] })[] {
  if (rows.length === 0) return rows as (T & { tags: Tag[] })[]
  const ids = rows.map((row) => row.session_id)
  // `json_each($session_ids_json)` expands the JSON-encoded id array inside
  // the IN clause so the prepared statement stays static regardless of how
  // many sessions the caller passes. The dashboard always hands us 50-200
  // ids; the JSON expansion is cheaper than rebuilding the SQL string and
  // re-preparing on every call.
  const listTagsForSessions = defineQuery({
    db,
    params: z.object({ session_ids_json: z.string() }),
    result: SessionTagRowSchema,
    sql: `SELECT st.session_id, t.tag_id, t.name, t.slug, t.color, t.created_at
          FROM ops_session_tags st
          JOIN ops_tags t ON t.tag_id = st.tag_id
          WHERE st.session_id IN (SELECT value FROM json_each($session_ids_json))
          ORDER BY t.name ASC`,
  })
  const tagRows = listTagsForSessions.all({
    session_ids_json: JSON.stringify(ids),
  })
  const bySession = new Map<string, Tag[]>()
  for (const tr of tagRows) {
    const { session_id, ...tag } = tr
    const sessionTags = bySession.get(session_id) ?? []
    sessionTags.push(tag)
    bySession.set(session_id, sessionTags)
  }
  return rows.map((row) => ({
    ...row,
    tags: bySession.get(row.session_id) ?? [],
  }))
}
