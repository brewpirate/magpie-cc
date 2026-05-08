import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { SessionSchema } from '@helios/core'
import { z } from 'zod'
import { execWrite } from 'zqlite'
import { newMemoryDb } from '../db'
import {
  getSessionOutcomes,
  getSessionsByProject,
  listSessions,
} from '../lib/queries/session-stats'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

interface SeedSession {
  sessionId: string
  startedAt?: string
  endedAt?: string | null
  source?: string
  model?: string
  cwd?: string | null
  errorCount?: number
  rateLimitHit?: number
  stopReason?: string | null
  costUsd?: number | null
  effectiveTokens?: number
}

function seedSession(opts: SeedSession): void {
  const startedAt = opts.startedAt ?? new Date().toISOString()
  const cwd = opts.cwd === undefined ? '/repo/foo' : opts.cwd
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO sessions (
         session_id, source, cwd, git_branch, model, started_at, ended_at,
         input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
         total_tokens, effective_tokens, cost_usd, duration_ms, error_count,
         rate_limit_hit, stop_reason, title, synced_at
       ) VALUES (?, ?, ?, NULL, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?, NULL, ?, ?, ?, NULL, ?)`,
    ).run(
      opts.sessionId,
      opts.source ?? 'ide',
      cwd,
      opts.model ?? 'claude-opus-4-7',
      startedAt,
      opts.endedAt === undefined ? startedAt : opts.endedAt,
      opts.effectiveTokens ?? 0,
      opts.costUsd ?? null,
      opts.errorCount ?? 0,
      opts.rateLimitHit ?? 0,
      opts.stopReason ?? null,
      startedAt,
    )
  })
}

describe('listSessions', () => {
  test('returns total + paginated slice', () => {
    for (let i = 0; i < 5; i++) {
      seedSession({ sessionId: `s${i}` })
    }
    const result = listSessions({ db, range: '30d', page: 1, limit: 2 })
    expect(result.total).toBe(5)
    expect(result.sessions).toHaveLength(2)
    expect(result.page).toBe(1)
    expect(result.limit).toBe(2)
  })

  test('filters by source and model', () => {
    seedSession({ sessionId: 's1', source: 'ide', model: 'claude-opus-4-7' })
    seedSession({ sessionId: 's2', source: 'cli', model: 'claude-opus-4-7' })
    seedSession({ sessionId: 's3', source: 'ide', model: 'claude-sonnet-4-6' })
    const result = listSessions({
      db,
      range: '30d',
      page: 1,
      limit: 50,
      source: 'ide',
      model: 'claude-opus-4-7',
    })
    expect(result.total).toBe(1)
    const [first] = z.array(SessionSchema).parse(result.sessions)
    expect(first?.session_id).toBe('s1')
  })

  test('hasErrors filter excludes sessions with error_count = 0', () => {
    seedSession({ sessionId: 'clean' })
    seedSession({ sessionId: 'broken', errorCount: 3 })
    const result = listSessions({
      db,
      range: '30d',
      page: 1,
      limit: 50,
      hasErrors: true,
    })
    expect(result.total).toBe(1)
    const [broken] = z.array(SessionSchema).parse(result.sessions)
    expect(broken?.session_id).toBe('broken')
  })
})

describe('getSessionOutcomes', () => {
  test('buckets each seeded session into the correct outcome', () => {
    seedSession({ sessionId: 'errored', errorCount: 1 })
    seedSession({ sessionId: 'rate_limited', rateLimitHit: 1 })
    seedSession({ sessionId: 'truncated', stopReason: 'max_tokens' })
    seedSession({ sessionId: 'unfinished', endedAt: null })
    seedSession({ sessionId: 'ok' })
    const result = getSessionOutcomes(db, 'today')
    expect(result.daily).toHaveLength(1)
    const today = result.daily[0]
    expect(today?.errored).toBe(1)
    expect(today?.rate_limited).toBe(1)
    expect(today?.truncated).toBe(1)
    expect(today?.unfinished).toBe(1)
    expect(today?.ok).toBe(1)
    expect(today?.total).toBe(5)
  })

  test('returns empty daily list when no sessions in range', () => {
    const result = getSessionOutcomes(db, 'today')
    expect(result.daily).toEqual([])
  })
})

describe('getSessionsByProject', () => {
  test('aggregates sessions per cwd, ordered by effective_tokens desc', () => {
    seedSession({ sessionId: 'a1', cwd: '/repo/a', effectiveTokens: 100 })
    seedSession({ sessionId: 'a2', cwd: '/repo/a', effectiveTokens: 200 })
    seedSession({ sessionId: 'b1', cwd: '/repo/b', effectiveTokens: 50 })
    const result = getSessionsByProject(db, 'today')
    expect(result.projects).toHaveLength(2)
    expect(result.projects[0]?.cwd).toBe('/repo/a')
    expect(result.projects[0]?.session_count).toBe(2)
    expect(result.projects[0]?.effective_tokens).toBe(300)
    expect(result.projects[1]?.cwd).toBe('/repo/b')
  })

  test('ignores sessions with NULL cwd', () => {
    seedSession({ sessionId: 'no_cwd', cwd: null })
    seedSession({ sessionId: 'has_cwd', cwd: '/repo/x' })
    const result = getSessionsByProject(db, 'today')
    expect(result.projects).toHaveLength(1)
    expect(result.projects[0]?.cwd).toBe('/repo/x')
  })
})
