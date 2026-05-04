import { describe, test, expect } from 'bun:test'
import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import { decisionsRouter } from '../routes/decisions'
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

    const app = decisionsRouter(db, noopDispatcher())
    const res = await app.fetch(makeRequest('GET', '/'))
    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/ops_decisions row validation failed/i)
  })
})
