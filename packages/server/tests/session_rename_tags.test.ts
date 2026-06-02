import { describe, expect, test } from 'bun:test'
import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import { sessionsRouter } from '../routes/sessions'
import { tagsRouter } from '../routes/tags'
import { makeRequest } from './helpers'

/**
 * End-to-end-ish tests for the session rename overlay + tag bridge added in
 * issue #113. Exercises the load-bearing behaviours: COALESCE precedence
 * (user_title takes priority over title), sync-untouched property
 * (overlay survives an UPDATE of `sessions.title`), and multi-tag AND
 * filtering.
 */

const SESSION_UUID = '11111111-2222-3333-4444-555555555555'
const SESSION_UUID_2 = '11111111-2222-3333-4444-666666666666'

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

interface Tag {
  tag_id: string
  name: string
  slug: string
  color: string | null
  created_at: string
}

interface Session {
  session_id: string
  title: string | null
  user_title: string | null
  tags: Tag[]
}

function seedSession(
  db: ReturnType<typeof newMemoryDb>,
  sessionId: string,
  title: string | null = null,
  startedAt = '2026-05-12T00:00:00Z',
): void {
  db.prepare(
    `INSERT INTO sessions (session_id, source, started_at, ended_at, title, synced_at)
     VALUES (?, 'ide', ?, ?, ?, '2026-05-12T00:01:00Z')`,
  ).run(sessionId, startedAt, startedAt, title)
}

describe('PATCH /sessions/:id/title', () => {
  test('sets a user_title and surfaces it on the session row', async () => {
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID, 'auto title from JSONL')
    const app = sessionsRouter(db, noopDispatcher())

    const res = await app.fetch(
      makeRequest('PATCH', `/${SESSION_UUID}/title`, {
        user_title: 'My better title',
      }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as Session
    expect(body.user_title).toBe('My better title')
    expect(body.title).toBe('auto title from JSONL')
  })

  test('null clears the override (idempotent on already-cleared)', async () => {
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID)
    const app = sessionsRouter(db, noopDispatcher())

    await app.fetch(
      makeRequest('PATCH', `/${SESSION_UUID}/title`, {
        user_title: 'temporary',
      }),
    )
    const clear = await app.fetch(
      makeRequest('PATCH', `/${SESSION_UUID}/title`, { user_title: null }),
    )
    expect(clear.status).toBe(200)
    const body = (await clear.json()) as Session
    expect(body.user_title).toBeNull()

    // No row left in the overrides table.
    const count = db
      .prepare('SELECT COUNT(*) AS count FROM ops_session_overrides')
      .get() as { count: number }
    expect(count.count).toBe(0)
  })

  test('rejects an unknown session id with 404', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())
    const res = await app.fetch(
      makeRequest('PATCH', `/${SESSION_UUID}/title`, {
        user_title: 'whatever',
      }),
    )
    expect(res.status).toBe(404)
  })

  test('rejects an invalid (non-UUID) session id with 400', async () => {
    const db = newMemoryDb()
    const app = sessionsRouter(db, noopDispatcher())
    const res = await app.fetch(
      makeRequest('PATCH', '/not-a-uuid/title', { user_title: 'x' }),
    )
    expect(res.status).toBe(400)
  })

  test('user_title survives a subsequent UPDATE of sessions.title (overlay precedence)', async () => {
    // This is the load-bearing property: sync_sessions.ts UPSERTs
    // sessions.title from JSONL ai-title events. The user override must
    // survive that. We simulate the sync UPDATE directly.
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID, 'original ai-title')
    const app = sessionsRouter(db, noopDispatcher())

    await app.fetch(
      makeRequest('PATCH', `/${SESSION_UUID}/title`, {
        user_title: 'user-owned title',
      }),
    )

    // Sync runs again, JSONL emits a new ai-title — clobbers sessions.title.
    db.prepare('UPDATE sessions SET title = ? WHERE session_id = ?').run(
      'new ai-title from sync',
      SESSION_UUID,
    )

    // GET the detail and confirm user_title is intact while title moved.
    const detail = await app.fetch(makeRequest('GET', `/${SESSION_UUID}`))
    const body = (await detail.json()) as { session: Session }
    expect(body.session.title).toBe('new ai-title from sync')
    expect(body.session.user_title).toBe('user-owned title')
  })
})

describe('POST/DELETE /sessions/:id/tags/:tagId (bridge)', () => {
  test('attaches a tag, surfaces it on the session row, idempotent on repeat', async () => {
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID)
    const app = sessionsRouter(db, noopDispatcher())
    const tagsApp = tagsRouter(db)
    const tag = (await (
      await tagsApp.fetch(makeRequest('POST', '/', { name: 'bug' }))
    ).json()) as Tag

    const first = await app.fetch(
      makeRequest('POST', `/${SESSION_UUID}/tags/${tag.tag_id}`),
    )
    expect(first.status).toBe(204)
    const second = await app.fetch(
      makeRequest('POST', `/${SESSION_UUID}/tags/${tag.tag_id}`),
    )
    expect(second.status).toBe(204)

    const list = await app.fetch(makeRequest('GET', '/?range=30d'))
    const body = (await list.json()) as { sessions: Session[] }
    const row = body.sessions.find((s) => s.session_id === SESSION_UUID)
    expect(row?.tags.length).toBe(1)
    expect(row?.tags[0]?.slug).toBe('bug')
  })

  test('404 when the tag does not exist', async () => {
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID)
    const app = sessionsRouter(db, noopDispatcher())
    const res = await app.fetch(
      makeRequest('POST', `/${SESSION_UUID}/tags/no-such-tag`),
    )
    expect(res.status).toBe(404)
  })

  test('DELETE is idempotent — 204 even when the attachment never existed', async () => {
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID)
    const app = sessionsRouter(db, noopDispatcher())
    const res = await app.fetch(
      makeRequest('DELETE', `/${SESSION_UUID}/tags/missing`),
    )
    expect(res.status).toBe(204)
  })
})

describe('GET /sessions?tag=foo,bar (AND filter)', () => {
  test('returns only sessions tagged with every requested slug', async () => {
    const db = newMemoryDb()
    seedSession(db, SESSION_UUID, null, '2026-05-12T10:00:00Z')
    seedSession(db, SESSION_UUID_2, null, '2026-05-12T11:00:00Z')
    const app = sessionsRouter(db, noopDispatcher())
    const tagsApp = tagsRouter(db)
    const a = (await (
      await tagsApp.fetch(makeRequest('POST', '/', { name: 'a' }))
    ).json()) as Tag
    const b = (await (
      await tagsApp.fetch(makeRequest('POST', '/', { name: 'b' }))
    ).json()) as Tag

    // Session 1 has both; session 2 has only `a`.
    await app.fetch(makeRequest('POST', `/${SESSION_UUID}/tags/${a.tag_id}`))
    await app.fetch(makeRequest('POST', `/${SESSION_UUID}/tags/${b.tag_id}`))
    await app.fetch(makeRequest('POST', `/${SESSION_UUID_2}/tags/${a.tag_id}`))

    // Filter on `a` alone — both come back.
    const onlyA = (await (
      await app.fetch(makeRequest('GET', '/?range=30d&tag=a'))
    ).json()) as { sessions: Session[]; total: number }
    expect(onlyA.total).toBe(2)

    // Filter on `a,b` — only session 1 matches (AND semantics).
    const both = (await (
      await app.fetch(makeRequest('GET', '/?range=30d&tag=a,b'))
    ).json()) as { sessions: Session[]; total: number }
    expect(both.total).toBe(1)
    expect(both.sessions[0]?.session_id).toBe(SESSION_UUID)

    // Filter on a nonexistent slug AND a real slug — zero matches.
    const none = (await (
      await app.fetch(makeRequest('GET', '/?range=30d&tag=a,nope'))
    ).json()) as { total: number }
    expect(none.total).toBe(0)
  })
})
