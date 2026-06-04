import { describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { newMemoryDb } from '../db'
import { sessionsRouter } from '../routes/sessions'
import { noopDispatcher } from './helpers'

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

// The GET /sessions/live response. The session row fields are optional because
// the empty-window test reads none of them; declared once so a column change
// surfaces in one place.
type LiveSessionsResponse = {
  sessions: Array<{
    session_id?: string
    forked_from_session_id?: string | null
    forked_from_message_uuid?: string | null
  }>
}

// Fetch GET /live off a fresh router over `db`, assert the 200, and return the
// parsed body. Replaces the router + fetch('/live') + status + cast block both
// live-session tests share.
async function fetchLiveSessions(db: Database): Promise<LiveSessionsResponse> {
  const app = sessionsRouter(db, noopDispatcher())
  const res = await app.fetch(new Request('http://localhost/live'))
  expect(res.status).toBe(200)
  return (await res.json()) as LiveSessionsResponse
}

describe('GET /sessions/live', () => {
  test('returns 200 for a live session whose forked_from_* columns are NULL', async () => {
    // Regression: the live SELECT did not select forked_from_session_id /
    // forked_from_message_uuid, so those arrived as `undefined` and failed
    // LiveSessionSchema's `.nullable()` (which rejects undefined) → 500.
    const db = newMemoryDb()
    insertLiveSession(db, '11111111-2222-3333-4444-555555555555')

    const body = await fetchLiveSessions(db)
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

    const body = await fetchLiveSessions(db)
    expect(body.sessions).toHaveLength(0)
  })
})
