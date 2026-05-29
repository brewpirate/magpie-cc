import { describe, test, expect } from 'bun:test'
import { newMemoryDb } from '../db'
import { createAnthropicClient } from '../lib/anthropic/client'
import { schedulesRouter } from '../routes/schedules'
import { makeRequest } from './helpers'
import { randomUUID } from 'crypto'

// These tests cover DB-row validation, not the NL parser, so the seam is never
// invoked — a fixed-config client satisfies the router's required dependency.
const anthropic = createAnthropicClient({
  getConfig: () => ({ rateLimitPerMin: 10, usageCacheTtlMs: 60_000 }),
})

describe('schedules API — DB row validation', () => {
  test('GET / returns 500 when ops_schedules.enabled is non-numeric text', async () => {
    const db = newMemoryDb()
    const id = randomUUID()
    // enabled is INTEGER affinity; non-numeric text gets stored as TEXT and
    // bun:sqlite returns a string, which ScheduleSchema.enabled (zSqliteBool
    // → 0 | 1) rejects. The new CHECK(enabled IN (0, 1)) constraint blocks
    // this insert path on fresh DBs; suspend it to simulate a pre-constraint
    // deployment with a stale row that the route's Zod parse must still
    // reject.
    db.prepare('PRAGMA ignore_check_constraints = 1').run()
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
    db.prepare('PRAGMA ignore_check_constraints = 0').run()

    const app = schedulesRouter(db, anthropic)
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

    // Stale enum value not in the TaskSchema status enum. Suspend CHECK
    // enforcement so the test mirrors a pre-constraint deployment with a stale
    // row that the route's Zod parse must still reject.
    db.prepare('PRAGMA ignore_check_constraints = 1').run()
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, schedule_id, created_at)
      VALUES (?, 'Bad', 'x', 'totally_not_a_real_status', ?, ?)
    `).run(randomUUID(), scheduleId, new Date().toISOString())
    db.prepare('PRAGMA ignore_check_constraints = 0').run()

    const app = schedulesRouter(db, anthropic)
    const res = await app.fetch(makeRequest('GET', `/${scheduleId}/runs`))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_tasks row validation failed/i)
  })
})
