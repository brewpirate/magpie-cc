import { describe, test, expect, mock } from 'bun:test'
import { newMemoryDb } from '../db'
import { decisionsRouter } from '../routes/decisions'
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

describe('decisions API — DB row validation', () => {
  test('GET / returns 500 when ops_decisions.prompt is a BLOB instead of TEXT', async () => {
    const db = newMemoryDb()
    // DecisionSchema has only z.string() fields and one z.enum — TEXT affinity
    // makes integer-into-TEXT-column tricks ineffective. Binding a
    // Uint8Array stores a BLOB regardless of column affinity, and bun:sqlite
    // returns it as Uint8Array, which z.string() rejects.
    db.prepare(`
      INSERT INTO ops_decisions (decision_id, session_id, prompt, status, created_at)
      VALUES (?, ?, ?, 'pending', ?)
    `).run(
      randomUUID(),
      randomUUID(),
      new Uint8Array([1, 2, 3]) as unknown as string,
      new Date().toISOString(),
    )

    const app = decisionsRouter(db)
    const res = await app.fetch(makeRequest('GET', '/'))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_decisions row validation failed/i)
  })
})
