import {
  createLogger,
  nextFireAt,
  nowIso,
  OpsScheduleRowSchema,
  randomUUIDv7,
} from '@magpie/core'
import { z } from 'zod'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'

/** Module logger for the schedule-materialization loop. */
const logger = createLogger('scheduler')

/**
 * Walks `ops_schedules` and materializes any schedule whose `next_fire_at`
 * has elapsed into a `ops_tasks` row. Idempotent — already-materialized
 * rows skip via the dedup on `(schedule_id, scheduled_for)`. Called on
 * the background scheduler-tick interval from `index.ts`.
 */
export function materializeSchedules(db: SqliteAdapter): void {
  const findDueSchedules = defineQuery({
    db,
    params: z.object({ now_iso: z.iso.datetime() }),
    result: OpsScheduleRowSchema,
    sql: `
      SELECT * FROM ops_schedules
      WHERE enabled = 1
        AND (next_fire_at IS NULL OR next_fire_at <= $now_iso)
    `,
  })

  const insertOpsTask = defineWrite({
    db,
    params: z.object({
      task_id: z.string(),
      title: z.string(),
      prompt: z.string(),
      cwd: z.string().nullable(),
      model: z.string().nullable(),
      schedule_id: z.string(),
      created_at: z.iso.datetime(),
    }),
    sql: `
      INSERT INTO ops_tasks (task_id, title, prompt, cwd, model, schedule_id, status, created_at)
      VALUES ($task_id, $title, $prompt, $cwd, $model, $schedule_id, 'pending', $created_at)
    `,
  })

  const updateScheduleFireTimes = defineWrite({
    db,
    params: z.object({
      last_fire_at: z.iso.datetime(),
      next_fire_at: z.iso.datetime().nullable(),
      schedule_id: z.string(),
    }),
    sql: `
      UPDATE ops_schedules
      SET last_fire_at = $last_fire_at, next_fire_at = $next_fire_at
      WHERE schedule_id = $schedule_id
    `,
  })

  // Capture one timestamp for the whole pass so the `now_iso` predicate the
  // SELECT runs against matches the `last_fire_at` / `created_at` values we
  // write back. `now` (Date) is also needed for `nextFireAt(...)` below.
  const now = new Date()
  const capturedAt = nowIso()

  const due = findDueSchedules.all({ now_iso: capturedAt })

  for (const sched of due) {
    const taskId = randomUUIDv7()
    const next = nextFireAt(sched.cron, now)

    logger.info(
      { scheduleId: sched.schedule_id, title: sched.title, taskId },
      'schedule fired',
    )

    execWrite(db, () => {
      insertOpsTask.run({
        task_id: taskId,
        title: sched.title,
        prompt: sched.prompt,
        cwd: sched.cwd,
        model: sched.model,
        schedule_id: sched.schedule_id,
        created_at: capturedAt,
      })

      updateScheduleFireTimes.run({
        last_fire_at: capturedAt,
        next_fire_at: next?.toISOString() ?? null,
        schedule_id: sched.schedule_id,
      })
    })
  }
}
