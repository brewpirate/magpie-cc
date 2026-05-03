import type { Database } from 'bun:sqlite'
import { randomUUID } from 'crypto'
import { nextFireAt, parseCron } from '@helios/core'
import { execWrite } from '../db'

export function materializeSchedules(db: Database): void {
  const now = new Date()
  const nowIso = now.toISOString()

  const due = db
    .prepare(`
    SELECT * FROM ops_schedules
    WHERE enabled = 1
      AND (next_fire_at IS NULL OR next_fire_at <= ?)
  `)
    .all(nowIso) as Array<{
    schedule_id: string
    title: string
    cron: string
    prompt: string
    cwd: string | null
    model: string | null
  }>

  for (const sched of due) {
    const taskId = randomUUID()
    const next = nextFireAt(sched.cron, now)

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
