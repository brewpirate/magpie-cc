import { type Tag, TagSchema } from '@helios/core'
import { z } from 'zod'
import type { SqliteAdapter } from 'zqlite'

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
  const placeholders = ids.map(() => '?').join(',')
  const tagRows = z.array(SessionTagRowSchema).parse(
    db
      .prepare(
        `SELECT st.session_id, t.tag_id, t.name, t.slug, t.color, t.created_at
         FROM ops_session_tags st
         JOIN ops_tags t ON t.tag_id = st.tag_id
         WHERE st.session_id IN (${placeholders})
         ORDER BY t.name ASC`,
      )
      .all(...ids),
  )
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
