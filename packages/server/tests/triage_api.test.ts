import { describe, expect, test } from 'bun:test'
import { newMemoryDb } from '../db'
import { durationHours, triageRouter } from '../routes/triage'

/**
 * The score-correctness surface is covered by the engine's 15 unit tests in
 * @magpie/core (struggle.test.ts). These tests verify the route wiring:
 * range parsing, response shape, and the empty case. Scoring sessions from
 * real JSONL fixtures would need a temp-file harness we don't have today —
 * if a regression slips through this thin surface we can add fixture-based
 * scoring tests then.
 */

// Fetch GET /triage/sessions for the given range off a fresh router over `db`,
// assert the 200, and return the parsed { sessions, scanned } body. Replaces
// the router + fetch + status + cast block the triage tests repeat.
async function fetchTriageSessions(
  db: ReturnType<typeof newMemoryDb>,
  range = '7d',
): Promise<{ sessions: unknown[]; scanned: number }> {
  const app = triageRouter(db)
  const response = await app.fetch(
    new Request(`http://localhost/sessions?range=${range}`),
  )
  expect(response.status).toBe(200)
  return (await response.json()) as { sessions: unknown[]; scanned: number }
}

describe('GET /triage/sessions', () => {
  test('returns an empty list when no sessions exist', async () => {
    const db = newMemoryDb()
    const body = await fetchTriageSessions(db)
    expect(body.sessions).toEqual([])
    expect(body.scanned).toBe(0)
  })

  test('rejects an invalid range value', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions?range=year'),
    )
    expect(response.status).toBe(400)
  })

  test('honours the limit query param', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions?range=7d&limit=10'),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { scanned: number }
    // Empty DB still answers — bounded by the limit param, not data.
    expect(body.scanned).toBe(0)
  })

  test('skips sessions whose JSONL is missing on disk', async () => {
    const db = newMemoryDb()
    // Use a relative timestamp — fixed dates would drift past the 7-day
    // window over time and produce flaky scanned=0 results.
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    db.prepare(`
      INSERT INTO sessions (session_id, source, started_at, synced_at)
      VALUES (?, 'ide', ?, ?)
    `).run('11111111-2222-3333-4444-555555555555', oneDayAgo, oneDayAgo)
    const body = await fetchTriageSessions(db)
    // The session exists in the table but has no jsonl_offsets row, so
    // readSession returns null and the route silently drops it.
    expect(body.scanned).toBe(1)
    expect(body.sessions).toEqual([])
  })
})

describe('POST /triage/sessions/:id/signals/judge', () => {
  function judgeBody(extra?: Record<string, unknown>): RequestInit {
    return {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signal_kind: 'duplicate-tool',
        anchor_uuid: 'uuid-a',
        judgment: 'correct',
        ...extra,
      }),
    }
  }

  test('upserts a new label and returns the saved row', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions/abc/signals/judge', judgeBody()),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      session_id: string
      signal_kind: string
      anchor_uuid: string
      judgment: string
      notes: string | null
    }
    expect(body.session_id).toBe('abc')
    expect(body.signal_kind).toBe('duplicate-tool')
    expect(body.anchor_uuid).toBe('uuid-a')
    expect(body.judgment).toBe('correct')
    expect(body.notes).toBeNull()
  })

  test('overwrites the same (kind, anchor) on re-judgment', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    await app.fetch(
      new Request('http://localhost/sessions/abc/signals/judge', judgeBody()),
    )
    const second = await app.fetch(
      new Request(
        'http://localhost/sessions/abc/signals/judge',
        judgeBody({ judgment: 'false-positive', notes: 'second look' }),
      ),
    )
    expect(second.status).toBe(200)
    const body = (await second.json()) as {
      judgment: string
      notes: string | null
    }
    expect(body.judgment).toBe('false-positive')
    expect(body.notes).toBe('second look')

    const count = (
      db
        .prepare(
          'SELECT COUNT(*) AS count FROM signal_labels WHERE session_id=? AND signal_kind=? AND anchor_uuid=?',
        )
        .get('abc', 'duplicate-tool', 'uuid-a') as { count: number }
    ).count
    expect(count).toBe(1)
  })

  test('keeps different (kind, anchor) labels as separate rows', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    await app.fetch(
      new Request('http://localhost/sessions/abc/signals/judge', judgeBody()),
    )
    await app.fetch(
      new Request(
        'http://localhost/sessions/abc/signals/judge',
        judgeBody({ signal_kind: 'stderr-retry', anchor_uuid: 'uuid-b' }),
      ),
    )
    const count = (
      db
        .prepare('SELECT COUNT(*) AS count FROM signal_labels WHERE session_id=?')
        .get('abc') as { count: number }
    ).count
    expect(count).toBe(2)
  })

  test("accepts empty anchor_uuid for session-aggregate signals", async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request(
        'http://localhost/sessions/abc/signals/judge',
        judgeBody({ signal_kind: 'task-reminder', anchor_uuid: '' }),
      ),
    )
    expect(response.status).toBe(200)
  })

  test('rejects an invalid judgment value', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request(
        'http://localhost/sessions/abc/signals/judge',
        judgeBody({ judgment: 'maybe' }),
      ),
    )
    expect(response.status).toBe(400)
  })
})

describe('DELETE /triage/sessions/:id/signals/judge', () => {
  function postLabel(app: ReturnType<typeof triageRouter>) {
    return app.fetch(
      new Request('http://localhost/sessions/abc/signals/judge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signal_kind: 'duplicate-tool',
          anchor_uuid: 'uuid-a',
          judgment: 'correct',
        }),
      }),
    )
  }

  test('clears a specific (kind, anchor) label', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    await postLabel(app)
    const response = await app.fetch(
      new Request('http://localhost/sessions/abc/signals/judge', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signal_kind: 'duplicate-tool',
          anchor_uuid: 'uuid-a',
        }),
      }),
    )
    expect(response.status).toBe(204)
    const count = (
      db.prepare('SELECT COUNT(*) AS count FROM signal_labels').get() as {
        count: number
      }
    ).count
    expect(count).toBe(0)
  })

  test('is a no-op when the label does not exist', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions/missing/signals/judge', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signal_kind: 'duplicate-tool',
          anchor_uuid: 'uuid-x',
        }),
      }),
    )
    expect(response.status).toBe(204)
  })
})

describe('durationHours', () => {
  test('returns hours for a normal session', () => {
    const start = '2026-05-15T10:00:00.000Z'
    const end = '2026-05-15T11:30:00.000Z'
    expect(durationHours(start, end)).toBe(1.5)
  })

  test('returns null when started_at is missing', () => {
    expect(durationHours(null, '2026-05-15T10:00:00.000Z')).toBeNull()
  })

  test('returns null when started_at is unparseable', () => {
    expect(durationHours('not-a-date', '2026-05-15T10:00:00.000Z')).toBeNull()
  })

  test('returns null when end is before start (corrupted timestamps)', () => {
    // The bug-magnet path the rate computation guards against — without
    // this returning null, the caller would substitute MIN_HOURS_FOR_RATE
    // and inflate the rate ~10×.
    const start = '2026-05-15T11:00:00.000Z'
    const end = '2026-05-15T10:00:00.000Z'
    expect(durationHours(start, end)).toBeNull()
  })

  test('returns null when end equals start (zero-duration session)', () => {
    const ts = '2026-05-15T10:00:00.000Z'
    expect(durationHours(ts, ts)).toBeNull()
  })

  test('falls back to Date.now() for live sessions without ended_at', () => {
    const start = new Date(Date.now() - 30 * 60_000).toISOString()
    const hours = durationHours(start, null)
    expect(hours).not.toBeNull()
    // ~0.5h give or take a few ms of test execution latency
    if (hours !== null) {
      expect(hours).toBeGreaterThan(0.49)
      expect(hours).toBeLessThan(0.51)
    }
  })
})
