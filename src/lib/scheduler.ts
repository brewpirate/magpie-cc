import type { Database } from 'bun:sqlite'
import { randomUUID } from 'crypto'
import { execWrite } from '../db'

// Supported cron grammar: "M H * * DOW"
// M: 0-59, H: 0-23, DOW: 0-6 or comma-separated list e.g. "1,2,3,4,5"
// All other fields must be "*"
const CRON_RE = /^(\d+)\s+(\d+)\s+\*\s+\*\s+([\d,]+)$/

export function parseCron(
  cron: string,
): { minute: number; hour: number; dows: number[] } | null {
  const m = CRON_RE.exec(cron.trim())
  if (!m) return null
  const minute = parseInt(m[1]!, 10)
  const hour = parseInt(m[2]!, 10)
  const dows = m[3]!.split(',').map(Number)
  if (minute > 59 || hour > 23 || dows.some((d) => d > 6)) return null
  return { minute, hour, dows }
}

export function nextFireAt(cron: string, from: Date = new Date()): Date | null {
  const parsed = parseCron(cron)
  if (!parsed) return null
  const { minute, hour, dows } = parsed

  // Search up to 8 days ahead (covers any DOW combination)
  const candidate = new Date(from)
  candidate.setSeconds(0, 0)
  candidate.setMinutes(candidate.getMinutes() + 1) // start from next minute

  for (let i = 0; i < 8 * 24 * 60; i++) {
    if (
      dows.includes(candidate.getDay()) &&
      candidate.getHours() === hour &&
      candidate.getMinutes() === minute
    ) {
      return candidate
    }
    candidate.setMinutes(candidate.getMinutes() + 1)
  }
  return null
}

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
