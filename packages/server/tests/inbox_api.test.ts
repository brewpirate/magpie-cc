import { describe, test, expect } from 'bun:test'
import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import { inboxRouter } from '../routes/inbox'
import { makeRequest } from './helpers'
import { randomUUID } from 'crypto'

function noopDispatcher(): Dispatcher {
  return {
    enqueue: () => {},
    emergencyStop: () => {},
    emergencyStopAll: () => {},
    injectMessage: () => true,
    runningCount: () => 0,
    queueDepth: () => 0,
    runningTaskIds: () => [],
  }
}

describe('inbox API — DB row validation', () => {
  test('GET / returns 500 when ops_inbox.read is non-numeric text', async () => {
    const db = newMemoryDb()
    // read is INTEGER affinity; non-numeric text becomes TEXT and fails the
    // InboxMessageSchema.read (zSqliteBool → 0 | 1) check. The new
    // CHECK(read IN (0, 1)) constraint blocks this insert on fresh DBs;
    // suspend it to simulate a pre-constraint deployment with a stale row
    // that the route's Zod parse must still reject.
    db.prepare('PRAGMA ignore_check_constraints = 1').run()
    db.prepare(`
      INSERT INTO ops_inbox (message_id, session_id, body, read, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      randomUUID(),
      'hello',
      'not_a_number' as unknown as number,
      new Date().toISOString(),
    )
    db.prepare('PRAGMA ignore_check_constraints = 0').run()

    const app = inboxRouter(db, noopDispatcher())
    const res = await app.fetch(makeRequest('GET', '/'))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_inbox row validation failed/i)
  })
})
