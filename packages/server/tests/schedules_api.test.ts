import { describe, test, expect, mock } from 'bun:test'
import { newMemoryDb } from '../db'
import { schedulesRouter } from '../routes/schedules'
import { randomUUID } from 'crypto'

mock.module('../lib/dispatcher', () => ({
  enqueue: () => {},
  emergencyStop: () => {},
  injectMessage: () => true,
  runningCount: () => 0,
  queueDepth: () => 0,
  runningTaskIds: () => [],
  emergencyStopAll: () => {},
}))

function makeRequest(method: string, path: string): Request {
  return new Request(`http://localhost${path}`, { method })
}

describe('schedules API — DB row validation', () => {
  test('GET / returns 500 when ops_schedules.enabled is non-numeric text', async () => {
    const db = newMemoryDb()
    const id = randomUUID()
    // enabled is INTEGER affinity; non-numeric text gets stored as TEXT and
    // bun:sqlite returns a string, which ScheduleSchema.enabled (z.number())
    // rejects.
    db.prepare(`
      INSERT INTO ops_schedules (schedule_id, title, cron, prompt, enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      id,
      'Bad',
      '* * * * *',
      'p',
      'not_a_number' as unknown as number,
      new Date().toISOString(),
    )

    const app = schedulesRouter(db)
    const res = await app.fetch(makeRequest('GET', '/'))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_schedules row validation failed/i)
  })

  test('GET /:id/runs returns 500 when an ops_tasks row violates the schema', async () => {
    const db = newMemoryDb()
    const scheduleId = randomUUID()
    db.prepare(`
      INSERT INTO ops_schedules (schedule_id, title, cron, prompt, created_at)
      VALUES (?, 'S', '* * * * *', 'p', ?)
    `).run(scheduleId, new Date().toISOString())

    // Stale enum value not in the TaskSchema status enum.
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, schedule_id, created_at)
      VALUES (?, 'Bad', 'x', 'totally_not_a_real_status', ?, ?)
    `).run(randomUUID(), scheduleId, new Date().toISOString())

    const app = schedulesRouter(db)
    const res = await app.fetch(makeRequest('GET', `/${scheduleId}/runs`))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_tasks row validation failed/i)
  })
})
