import { describe, test, expect } from 'bun:test'
import { newMemoryDb } from '../db'
import { decisionsRouter } from '../routes/decisions'
import { makeRequest, noopDispatcher, expectRowValidationError } from './helpers'
import { randomUUID } from 'crypto'

// The decision-create response shape, asserted on by the idempotency tests.
type DecisionResponse = { decision_id: string; created: boolean }

// Build a decisions router and a `makePost` that POSTs an identical
// create-decision body (same session_id + prompt) each call — the idempotency
// tests fire it twice and compare the returned decision_id. Replaces the
// db + router + sessionId + makePost setup both tests open with.
function makeDecisionPoster(prompt: string): () => Promise<Response> {
  const db = newMemoryDb()
  const app = decisionsRouter(db, noopDispatcher())
  const sessionId = randomUUID()
  return async () => app.fetch(makeRequest('POST', '/', { session_id: sessionId, prompt }))
}

// Parse a create-decision response body. Replaces the
// `(await res.json()) as { decision_id; created }` cast both tests repeat.
async function parseDecision(response: Response): Promise<DecisionResponse> {
  return (await response.json()) as DecisionResponse
}

describe('decisions API — idempotent create', () => {
  test('concurrent identical POSTs both return the same decision_id', async () => {
    const makePost = makeDecisionPoster('Is this safe?')

    const [res1, res2] = await Promise.all([makePost(), makePost()])
    expect(res1.status).toBe(200)
    expect(res2.status).toBe(200)
    const json1 = await parseDecision(res1)
    const json2 = await parseDecision(res2)
    expect(json1.decision_id).toBe(json2.decision_id)
    expect(typeof json1.decision_id).toBe('string')
  })

  test('sequential identical POSTs return the same decision_id with created=false on second', async () => {
    const makePost = makeDecisionPoster('Continue?')

    const res1 = await makePost()
    const res2 = await makePost()
    const json1 = await parseDecision(res1)
    const json2 = await parseDecision(res2)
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
    await expectRowValidationError({ response: res, table: 'ops_decisions' })
  })
})
