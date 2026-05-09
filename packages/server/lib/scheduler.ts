import type { Database } from 'bun:sqlite'
import { createLogger, nextFireAt, OpsScheduleRowSchema } from '@helios/core'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import { execWrite } from 'zqlite'

const logger = createLogger('scheduler')

export function materializeSchedules(db: Database): void {
  const now = new Date()
  const nowIso = now.toISOString()

  const due = z.array(OpsScheduleRowSchema).parse(
    db
      .prepare(`
    SELECT * FROM ops_schedules
    WHERE enabled = 1
      AND (next_fire_at IS NULL OR next_fire_at <= ?)
  `)
      .all(nowIso),
  )

  for (const sched of due) {
    const taskId = randomUUID()
    const next = nextFireAt(sched.cron, now)

    logger.info(
      { scheduleId: sched.schedule_id, title: sched.title, taskId },
      'schedule fired',
    )

    execWrite(db, () => {
      db.prepare(`
        INSERT INTO ops_tasks (task_id, title, prompt, cwd, model, schedule_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(
        taskId,
        sched.title,
        sched.prompt,
        sched.cwd,
        sched.model,
        sched.schedule_id,
        nowIso,
      )

      db.prepare(`
        UPDATE ops_schedules
        SET last_fire_at = ?, next_fire_at = ?
        WHERE schedule_id = ?
      `).run(nowIso, next?.toISOString() ?? null, sched.schedule_id)
    })
  }
}
