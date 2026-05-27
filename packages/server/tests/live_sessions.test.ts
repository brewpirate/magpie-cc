import { describe, expect, test } from 'bun:test'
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

// Insert a session row that satisfies the live-window predicate
// (`ended_at IS NULL AND synced_at > cutoff`). `forked_from_*` are left at
// their column defaults (NULL) on purpose — that is the exact state that
// regressed: the live SELECT omitted those columns, so the route's
// `LiveSessionSchema.parse(...)` saw `undefined` and 500'd.
function insertLiveSession(db: Database, sessionId: string): void {
  const nowIso = new Date().toISOString()
  db.prepare(
    `INSERT INTO sessions (session_id, source, cwd, started_at, ended_at, synced_at)
     VALUES (?, 'ide', '/tmp/live-project', ?, NULL, ?)`,
  ).run(sessionId, nowIso, nowIso)
}

describe('GET /sessions/live', () => {
  test('returns 200 for a live session whose forked_from_* columns are NULL', async () => {
    // Regression: the live SELECT did not select forked_from_session_id /
    // forked_from_message_uuid, so those arrived as `undefined` and failed
    // LiveSessionSchema's `.nullable()` (which rejects undefined) → 500.
    const db = newMemoryDb()
    insertLiveSession(db, '11111111-2222-3333-4444-555555555555')
    const app = sessionsRouter(db, noopDispatcher())

    const res = await app.fetch(new Request('http://localhost/live'))
    expect(res.status).toBe(200)

    const body = (await res.json()) as {
      sessions: Array<{
        session_id: string
        forked_from_session_id: string | null
        forked_from_message_uuid: string | null
      }>
    }
    expect(body.sessions).toHaveLength(1)
    const liveSession = body.sessions[0]
    if (liveSession === undefined) throw new Error('expected one live session')
    expect(liveSession.session_id).toBe(
      '11111111-2222-3333-4444-555555555555',
    )
    // The previously-missing columns are now present as null, not undefined.
    expect(liveSession.forked_from_session_id).toBeNull()
    expect(liveSession.forked_from_message_uuid).toBeNull()
  })

  test('returns an empty list when no sessions fall in the live window', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())

    const res = await app.fetch(new Request('http://localhost/live'))
    expect(res.status).toBe(200)

    const body = (await res.json()) as { sessions: unknown[] }
    expect(body.sessions).toHaveLength(0)
  })
})
