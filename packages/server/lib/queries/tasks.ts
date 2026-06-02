import { OpsTaskRowSchema } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, type QueryHandle, type SqliteAdapter } from 'zqlite'

/**
 * Result shape for the task-status lookup. Derived from {@link OpsTaskRowSchema}
 * via `.pick()` rather than hand-written as `z.object({ status: z.string() })`
 * so the row schema stays the single source of truth: the `status` enum (and
 * any future change to it) propagates here automatically. This is the
 * canonical example of the "query result schemas derive from row schemas"
 * rule in `.claude/rules/zod-schemas.md`.
 */
const FindTaskStatusResultSchema = OpsTaskRowSchema.pick({ status: true })

/**
 * Factory for the "find a task's status by id" query. Used by routes that
 * need to gate an action on a task's current status — `tasks.ts` (cancel,
 * approve, rerun, delete) and `dispatcher.ts` (manual trigger) both need the
 * same lookup, so it lives here once instead of as two near-identical inline
 * handles.
 *
 * `defineQuery` binds the database connection at definition time, so this
 * cannot be a top-level handle: each router factory holds its own `db` and
 * calls `createFindTaskStatus(db)` once during construction. Mirrors the
 * `createFindRunningTaskForSession` shape in `./common`.
 *
 * @param db - The SQLite adapter the handle binds its prepared statement to.
 */
export function createFindTaskStatus(
  db: SqliteAdapter,
): QueryHandle<
  z.ZodObject<{ task_id: z.ZodString }>,
  typeof FindTaskStatusResultSchema
> {
  return defineQuery({
    db,
    params: z.object({ task_id: z.string() }),
    result: FindTaskStatusResultSchema,
    sql: 'SELECT status FROM ops_tasks WHERE task_id = $task_id',
  })
}
