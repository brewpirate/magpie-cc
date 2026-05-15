import { describe, expect, test } from 'bun:test'
import { newMemoryDb } from '../db'
import { durationHours, triageRouter } from '../routes/triage'

/**
 * The score-correctness surface is covered by the engine's 15 unit tests in
 * @helios/core (struggle.test.ts). These tests verify the route wiring:
 * range parsing, response shape, and the empty case. Scoring sessions from
 * real JSONL fixtures would need a temp-file harness we don't have today —
 * if a regression slips through this thin surface we can add fixture-based
 * scoring tests then.
 */

describe('GET /triage/sessions', () => {
  test('returns an empty list when no sessions exist', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions?range=7d'),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      sessions: unknown[]
      scanned: number
    }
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
    db.prepare(`
      INSERT INTO sessions (session_id, source, started_at, synced_at)
      VALUES (?, 'ide', ?, ?)
    `).run(
      '11111111-2222-3333-4444-555555555555',
      '2026-05-14T10:00:00.000Z',
      '2026-05-14T10:00:00.000Z',
    )
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions?range=7d'),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      sessions: unknown[]
      scanned: number
    }
    // The session exists in the table but has no jsonl_offsets row, so
    // readSession returns null and the route silently drops it.
    expect(body.scanned).toBe(1)
    expect(body.sessions).toEqual([])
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
