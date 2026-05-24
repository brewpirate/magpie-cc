import type { Database } from 'bun:sqlite'
import { z } from 'zod'
import { defineQuery, type QueryHandle } from 'zqlite'

/**
 * Result shape for `SELECT COUNT(*) AS n` aggregates. Used everywhere a
 * route or lib needs a single row count — extracted here so the schema
 * is declared once and `n: z.number().int()` doesn't drift between files.
 */
export const CountRowSchema = z.object({ n: z.number().int() })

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
  db: Database,
): QueryHandle<
  z.ZodObject<{ session_id: z.ZodString }>,
  z.ZodObject<{ task_id: z.ZodString }>
> {
  return defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: z.object({ task_id: z.string() }),
    sql: "SELECT task_id FROM ops_tasks WHERE session_id = $session_id AND status='running' LIMIT 1",
  })
}
