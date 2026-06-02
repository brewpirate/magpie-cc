import { createLogger } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from './dispatcher'

/** Module logger for startup orphan-task reconciliation. */
const logger = createLogger('dispatcher-reconcile')

/**
 * Cap on how many task IDs we name in the startup log line. A reconciliation
 * that drains hundreds of orphans should still leave an audit trail without
 * flooding the log; the full count is always reported alongside the sample.
 */
const MAX_LOGGED_RECONCILED_IDS = 20

/**
 * Marker written to `output_summary` for rows reconciled by
 * {@link reconcileRunningOrphans}. The exact string is part of the contract
 * with operator tooling that distinguishes "task ran and failed" from "task
 * stranded by a server restart".
 */
export const RUNNING_ORPHAN_MARKER = 'orphaned: server restarted mid-execution'

const PendingTaskIdRowSchema = z.object({ task_id: z.string() })
const RunningTaskRowSchema = z.object({
  task_id: z.string(),
  consecutive_failures: z.number().int(),
})

/**
 * Options for {@link reconcilePendingTasks}. Both fields are required: the
 * function reads `pending` rows from `db` and reconciles them against the
 * in-memory queue owned by `dispatcher`.
 */
export interface ReconcilePendingTasksOpts {
  db: SqliteAdapter
  dispatcher: Dispatcher
}

/**
 * Drain tasks the previous process left behind. Approving a task commits
 * `status='pending'` to the database inside a transaction, then enqueues it in
 * the dispatcher's in-memory queue *outside* that transaction (see
 * {@link Dispatcher.enqueue} call sites in `routes/tasks.ts`). A crash in the
 * window between the commit and the enqueue strands the task: durable in the
 * DB as `pending`, but absent from the queue, so it never runs.
 *
 * This is the standard durable-queue recovery: on startup, reconcile DB truth
 * against queue state by re-enqueueing every `pending` task that isn't already
 * running. Because {@link Dispatcher.enqueue} is idempotent, this is safe even
 * if some tasks were enqueued before the crash. Must run before the HTTP
 * server begins accepting requests so the queue reflects DB truth from the
 * first request.
 *
 * Scope is deliberately narrow: only `pending` orphans.
 * {@link reconcileRunningOrphans} handles the sibling failure mode where a
 * task was mid-execution when the process died.
 *
 * @param opts.db - SQLite connection to read pending tasks from
 * @param opts.dispatcher - Dispatcher whose queue is reconciled against the DB
 * @returns Count of tasks re-enqueued
 */
export function reconcilePendingTasks(opts: ReconcilePendingTasksOpts): number {
  const { db, dispatcher } = opts

  const findPendingTaskIds = defineQuery({
    db,
    params: z.object({}),
    result: PendingTaskIdRowSchema,
    sql: "SELECT task_id FROM ops_tasks WHERE status='pending' ORDER BY created_at ASC",
  })

  // Skip anything the dispatcher already considers live. At startup this set is
  // empty, but checking it keeps the function correct if it is ever called
  // against a warm dispatcher.
  const alreadyRunning = new Set(dispatcher.runningTaskIds())
  const pendingRows = findPendingTaskIds.all({})

  const reconciledIds: string[] = []
  for (const { task_id } of pendingRows) {
    if (alreadyRunning.has(task_id)) continue
    dispatcher.enqueue(task_id)
    reconciledIds.push(task_id)
  }

  if (reconciledIds.length > 0) {
    logger.info(
      {
        enqueued: reconciledIds.length,
        taskIds: reconciledIds.slice(0, MAX_LOGGED_RECONCILED_IDS),
        truncated: reconciledIds.length > MAX_LOGGED_RECONCILED_IDS,
      },
      'reconciled orphaned pending tasks on startup',
    )
  }

  return reconciledIds.length
}

/**
 * Options for {@link reconcileRunningOrphans}. Only `db` is required — the
 * function transitions DB state and does not touch the dispatcher's queue,
 * because the orphans are by definition tasks no live dispatcher knows about.
 */
export interface ReconcileRunningOrphansOpts {
  db: SqliteAdapter
}

/**
 * Reconcile tasks left in `status='running'` by a previous process crash.
 *
 * `spawnTask` flips a row to `running` and registers it in the dispatcher's
 * in-memory `running` map. If the server crashes (SIGKILL, OOM, hard restart)
 * before {@link onTaskExit} can transition the row to `completed`/`failed`,
 * the row stays `running` forever — the child subprocess died with the
 * server, and on restart the in-memory map is empty so nothing ever moves the
 * row out of `running`. The dashboard shows a permanently-"running" task
 * that isn't.
 *
 * **Policy: fail-and-let-the-operator-rerun.** Auto-rerun risks duplicate
 * side effects (the original run may have partially completed before the
 * crash — the whole reason approval→enqueue durability matters). Marking as
 * `failed` is non-destructive: the existing rerun affordance in the dashboard
 * lets the operator decide whether to re-dispatch, and `consecutive_failures`
 * increments so existing throttling applies.
 *
 * Each reconciled row gets:
 * - `status = 'failed'`
 * - `ended_at = now()`
 * - `output_summary = {@link RUNNING_ORPHAN_MARKER}` (operator tooling can
 *   filter on this exact string to distinguish "the task ran and failed"
 *   from "the task was stranded")
 * - `consecutive_failures` incremented by 1
 *
 * Must run before the HTTP server accepts requests so the dashboard never
 * shows the stranded-`running` state. Call after {@link reconcilePendingTasks}
 * — order doesn't affect correctness since the two functions target disjoint
 * statuses, but the audit log reads more naturally with pending recovery
 * first (the happy path) then orphan reconciliation (the crash recovery).
 *
 * @param opts.db - SQLite connection to reconcile against
 * @returns Count of rows transitioned to `failed`
 */
export function reconcileRunningOrphans(
  opts: ReconcileRunningOrphansOpts,
): number {
  const { db } = opts

  const findRunningTasks = defineQuery({
    db,
    params: z.object({}),
    result: RunningTaskRowSchema,
    sql: "SELECT task_id, consecutive_failures FROM ops_tasks WHERE status='running' ORDER BY created_at ASC",
  })

  // UPDATE … RETURNING task_id surfaces the rows actually transitioned —
  // the defensive `AND status='running'` clause filters out rows another
  // writer flipped between our SELECT and our UPDATE, and `.all()` returns
  // an empty array for those iterations. This preserves the honest-count
  // semantics of the previous `result.changes > 0` check without needing
  // RunResult from `.run()` (which zqlite's QueryHandle.run() doesn't
  // expose). SQLite has supported UPDATE...RETURNING since 3.35.
  const failRunningOrphan = defineQuery({
    db,
    params: z.object({
      ended_at: z.iso.datetime(),
      output_summary: z.string(),
      consecutive_failures: z.number().int(),
      task_id: z.string(),
    }),
    result: z.object({ task_id: z.string() }),
    sql: `UPDATE ops_tasks
          SET status='failed',
              ended_at=$ended_at,
              output_summary=$output_summary,
              consecutive_failures=$consecutive_failures
          WHERE task_id=$task_id AND status='running'
          RETURNING task_id`,
  })

  const runningRows = findRunningTasks.all({})
  if (runningRows.length === 0) return 0

  const reconciledIds: string[] = []
  execWrite(db, () => {
    const endedAt = new Date().toISOString()
    for (const row of runningRows) {
      const updated = failRunningOrphan.all({
        ended_at: endedAt,
        output_summary: RUNNING_ORPHAN_MARKER,
        consecutive_failures: row.consecutive_failures + 1,
        task_id: row.task_id,
      })
      if (updated.length > 0) reconciledIds.push(row.task_id)
    }
  })

  logger.warn(
    {
      reconciled: reconciledIds.length,
      taskIds: reconciledIds.slice(0, MAX_LOGGED_RECONCILED_IDS),
      truncated: reconciledIds.length > MAX_LOGGED_RECONCILED_IDS,
    },
    'reconciled orphaned running tasks on startup',
  )

  return reconciledIds.length
}
