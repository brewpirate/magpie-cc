import { describe, test, expect } from 'bun:test'
import { newMemoryDb } from '../db'
import { inboxRouter } from '../routes/inbox'
import { makeRequest, noopDispatcher, expectRowValidationError } from './helpers'
import { randomUUID } from 'crypto'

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
    await expectRowValidationError({ response: res, table: 'ops_inbox' })
  })
})
