import { describe, test, expect, mock } from 'bun:test'
import { newMemoryDb } from '../db'
import { inboxRouter } from '../routes/inbox'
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

describe('inbox API — DB row validation', () => {
  test('GET / returns 500 when ops_inbox.read is non-numeric text', async () => {
    const db = newMemoryDb()
    // read is INTEGER affinity; non-numeric text becomes TEXT and fails the
    // InboxMessageSchema.read (z.number()) check.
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

    const app = inboxRouter(db)
    const res = await app.fetch(makeRequest('GET', '/'))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_inbox row validation failed/i)
  })
})
