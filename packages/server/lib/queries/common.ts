import { OpsTaskRowSchema } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, type QueryHandle, type SqliteAdapter } from 'zqlite'

/**
 * Result shape for `SELECT COUNT(*) AS count` aggregates. Used everywhere a
 * route or lib needs a single row count — extracted here so the schema
 * is declared once and `count: z.number().int()` doesn't drift between files.
 */
export const CountRowSchema = z.object({ count: z.number().int() })

/**
 * Result shape for the running-task lookup. Derived from {@link OpsTaskRowSchema}
 * via `.pick()` rather than hand-written so the row schema stays the single
 * source of truth (the "query result schemas derive from row schemas" rule in
 * `.claude/rules/zod-schemas.md`).
 */
const RunningTaskRowSchema = OpsTaskRowSchema.pick({ task_id: true })

/**
 * Factory for the "find a session's currently-running task" query. Used by
 * routes that need to inject a message or answer into a live task —
 * `decisions.ts`, `inbox.ts`, `sessions.ts` all need the same lookup.
 *
 * `defineQuery` binds the database connection at definition time, so this
 * cannot be a top-level handle: each router factory holds its own `db` and
 * calls `createFindRunningTaskForSession(db)` once during construction.
 */
export function createFindRunningTaskForSession(
  db: SqliteAdapter,
): QueryHandle<
  z.ZodObject<{ session_id: z.ZodString }>,
  typeof RunningTaskRowSchema
> {
  return defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: RunningTaskRowSchema,
    sql: "SELECT task_id FROM ops_tasks WHERE session_id = $session_id AND status='running' LIMIT 1",
  })
}
