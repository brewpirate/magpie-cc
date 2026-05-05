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

describe('decisions API — idempotent create', () => {
  test('concurrent identical POSTs both return the same decision_id', async () => {
    const db = newMemoryDb()
    const app = decisionsRouter(db, noopDispatcher())
    const sessionId = randomUUID()
    const makePost = () =>
      app.fetch(makeRequest('POST', '/', { session_id: sessionId, prompt: 'Is this safe?' }))

    const [res1, res2] = await Promise.all([makePost(), makePost()])
    expect(res1.status).toBe(200)
    expect(res2.status).toBe(200)
    const json1 = (await res1.json()) as { decision_id: string; created: boolean }
    const json2 = (await res2.json()) as { decision_id: string; created: boolean }
    expect(json1.decision_id).toBe(json2.decision_id)
    expect(typeof json1.decision_id).toBe('string')
  })

  test('sequential identical POSTs return the same decision_id with created=false on second', async () => {
    const db = newMemoryDb()
    const app = decisionsRouter(db, noopDispatcher())
    const sessionId = randomUUID()
    const makePost = () =>
      app.fetch(makeRequest('POST', '/', { session_id: sessionId, prompt: 'Continue?' }))

    const res1 = await makePost()
    const res2 = await makePost()
    const json1 = (await res1.json()) as { decision_id: string; created: boolean }
    const json2 = (await res2.json()) as { decision_id: string; created: boolean }
    expect(json1.decision_id).toBe(json2.decision_id)
    expect(json1.created).toBe(true)
    expect(json2.created).toBe(false)
  })
})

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
