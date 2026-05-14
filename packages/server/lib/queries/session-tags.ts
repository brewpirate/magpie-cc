import type { Database } from 'bun:sqlite'
import { type Tag, TagSchema } from '@helios/core'
import { z } from 'zod'

const SessionTagRowSchema = TagSchema.extend({ session_id: z.string() })

/**
 * Decorates a list of session rows with their `tags` array, mutating the
 * input rows in place. One follow-up query per call regardless of session
 * count — fetches all tag→session links for the page and groups them by
 * session_id in code rather than paying for N+1 round-trips or a CROSS
 * JOIN that duplicates session rows.
 *
 * Rows that have no tags get `[]` rather than `undefined` so the
 * `SessionSchema.array().parse(...)` step at the route boundary doesn't
 * trip on the new required `tags` field.
 *
 * @param db - SQLite handle
 * @param rows - Session rows; must each have a `session_id` field
 */
export function attachTagsToSessions<T extends { session_id: string }>(
  db: Database,
  rows: T[],
): (T & { tags: Tag[] })[] {
  if (rows.length === 0) return rows as (T & { tags: Tag[] })[]
  const ids = rows.map((r) => r.session_id)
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
    const arr = bySession.get(session_id) ?? []
    arr.push(tag)
    bySession.set(session_id, arr)
  }
  return rows.map((r) => ({ ...r, tags: bySession.get(r.session_id) ?? [] }))
}

/**
 * Returns the `session_id`s that have ALL of the given tag slugs assigned.
 * Used to back the multi-tag `?tag=foo&tag=bar` filter on `GET /sessions`
 * with AND semantics. An empty slug list returns `null` (caller should
 * treat that as "no tag filter"); a slug that doesn't match any tag still
 * counts toward the AND, so the result is `[]` and no sessions match.
 *
 * @param db - SQLite handle
 * @param slugs - Tag slugs (already lowercased) the session must possess
 */
export function sessionIdsWithAllTags(
  db: Database,
  slugs: string[],
): string[] | null {
  if (slugs.length === 0) return null
  const placeholders = slugs.map(() => '?').join(',')
  const rows = z.array(z.object({ session_id: z.string() })).parse(
    db
      .prepare(
        `SELECT st.session_id
           FROM ops_session_tags st
           JOIN ops_tags t ON t.tag_id = st.tag_id
           WHERE t.slug IN (${placeholders})
           GROUP BY st.session_id
           HAVING COUNT(DISTINCT t.slug) = ?`,
      )
      .all(...slugs, slugs.length),
  )
  return rows.map((r) => r.session_id)
}
