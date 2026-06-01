import { describe, test, expect } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import { sessionsRouter } from '../routes/sessions'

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

const SID = '11111111-2222-3333-4444-555555555555'

interface PostBody {
  cwd: string
  source?: string
}

async function post(
  app: ReturnType<typeof sessionsRouter>,
  id: string,
  body: PostBody | string,
): Promise<Response> {
  return app.fetch(
    new Request(`http://localhost/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

function rowCount(db: Database, sessionId: string): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS count FROM sessions WHERE session_id = ?')
      .get(sessionId) as { count: number }
  ).count
}

describe('POST /sessions/:id placeholder provisioning (issue #155)', () => {
  test('creates a placeholder row, returns 200 with SessionSchema-shaped body', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())

    const res = await post(app, SID, { cwd: '/tmp/project-a' })
    expect(res.status).toBe(200)

    const body = (await res.json()) as {
      session_id: string
      cwd: string | null
      source: string | null
      ended_at: string | null
      last_event_ts: string | null
      total_tokens: number
      tags: unknown[]
    }
    expect(body.session_id).toBe(SID)
    expect(body.cwd).toBe('/tmp/project-a')
    expect(body.source).toBe('ide')
    expect(body.ended_at).toBeNull()
    expect(body.last_event_ts).toBeNull()
    expect(body.total_tokens).toBe(0)
    expect(body.tags).toEqual([])

    expect(rowCount(db, SID)).toBe(1)
  })

  test('idempotent — second POST returns 200 and does not create a duplicate row', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())

    const first = await post(app, SID, { cwd: '/tmp/project-a' })
    expect(first.status).toBe(200)
    const firstBody = (await first.json()) as { session_id: string; cwd: string | null }

    const second = await post(app, SID, { cwd: '/tmp/project-b' })
    expect(second.status).toBe(200)
    const secondBody = (await second.json()) as { session_id: string; cwd: string | null }

    // ON CONFLICT DO NOTHING: original cwd is preserved, second body's
    // value is ignored. This is the contract — placeholder is established
    // once, not overwritten by subsequent provisioning attempts.
    expect(secondBody.session_id).toBe(firstBody.session_id)
    expect(secondBody.cwd).toBe('/tmp/project-a')
    expect(rowCount(db, SID)).toBe(1)
  })

  test('rejects invalid UUID with 400', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())
    const res = await post(app, 'not-a-uuid', { cwd: '/tmp/x' })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: string }
    expect(body.error).toContain('invalid session id')
  })

  test('rejects missing cwd with 400 (Zod body validation)', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())
    const res = await post(app, SID, {} as PostBody)
    expect(res.status).toBe(400)
  })

  test('rejects empty-string cwd with 400 (Zod min(1))', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())
    const res = await post(app, SID, { cwd: '' })
    expect(res.status).toBe(400)
  })

  test('concurrent POSTs for the same UUID end with exactly one row', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())

    // Fire all five in parallel — ON CONFLICT DO NOTHING plus execWrite's
    // serialisation must keep the row count at 1.
    const responses = await Promise.all([
      post(app, SID, { cwd: '/tmp/a' }),
      post(app, SID, { cwd: '/tmp/b' }),
      post(app, SID, { cwd: '/tmp/c' }),
      post(app, SID, { cwd: '/tmp/d' }),
      post(app, SID, { cwd: '/tmp/e' }),
    ])
    for (const res of responses) expect(res.status).toBe(200)
    expect(rowCount(db, SID)).toBe(1)
  })
})
