import type { Database } from 'bun:sqlite'
import { createLogger } from '@helios/core'
import { z } from 'zod'
import { defineQuery } from 'zqlite'
import type { Dispatcher } from './dispatcher'

const logger = createLogger('dispatcher-reconcile')

/**
 * Cap on how many task IDs we name in the startup log line. A reconciliation
 * that drains hundreds of orphans should still leave an audit trail without
 * flooding the log; the full count is always reported alongside the sample.
 */
const MAX_LOGGED_RECONCILED_IDS = 20

const PendingTaskIdRowSchema = z.object({ task_id: z.string() })

/**
 * Options for {@link reconcilePendingTasks}. Both fields are required: the
 * function reads `pending` rows from `db` and reconciles them against the
 * in-memory queue owned by `dispatcher`.
 */
export interface ReconcilePendingTasksOpts {
  db: Database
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
 * Scope is deliberately narrow (issue #50): only `pending` orphans. Tasks
 * stranded as `running` after a mid-execution crash are a separate recovery
 * problem tracked elsewhere.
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
