import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { SessionSchema } from '@magpie/core'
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

  test('accountId filter restricts result to sessions attributed to that account (Phase 4)', () => {
    execWrite(db, () => {
      db.prepare(
        "INSERT INTO account_switches (switched_at, account_id, previous_account_id) VALUES " +
          "('2026-05-21T00:00:00.000Z', 'acct-a', NULL)," +
          "('2026-05-25T00:00:00.000Z', 'acct-b', 'acct-a')",
      ).run()
    })
    seedSession({ sessionId: 'pre', startedAt: '2026-05-20T12:00:00.000Z' })
    seedSession({ sessionId: 'mid', startedAt: '2026-05-23T12:00:00.000Z' })
    seedSession({ sessionId: 'late', startedAt: '2026-05-26T12:00:00.000Z' })

    const onlyA = listSessions({
      db,
      range: '30d',
      page: 1,
      limit: 10,
      accountId: 'acct-a',
    })
    expect(onlyA.total).toBe(1)
    const [matchedA] = z.array(SessionSchema).parse(onlyA.sessions)
    expect(matchedA?.session_id).toBe('mid')

    const onlyB = listSessions({
      db,
      range: '30d',
      page: 1,
      limit: 10,
      accountId: 'acct-b',
    })
    expect(onlyB.total).toBe(1)
    const [matchedB] = z.array(SessionSchema).parse(onlyB.sessions)
    expect(matchedB?.session_id).toBe('late')

    // Sanity: unattributed pre-Phase-2 row drops out of any account-scoped
    // view (SQL three-valued logic: `NULL = $account_id` is false).
    expect(onlyA.sessions.some((s) => (s as { session_id: string }).session_id === 'pre')).toBe(false)
    expect(onlyB.sessions.some((s) => (s as { session_id: string }).session_id === 'pre')).toBe(false)
  })

  test('attaches account_id matching accountAtTime(started_at) per row (Phase 4)', () => {
    // Two account switches at known instants — every session listed below
    // must resolve to the same account the single-lookup attribution returns.
    // Pick timestamps inside the default `range: '30d'` window so the test
    // exercises the projection rather than the range filter (today is
    // 2026-05-28; reach back ~10 days).
    execWrite(db, () => {
      db.prepare(
        "INSERT INTO account_switches (switched_at, account_id, previous_account_id) VALUES " +
          "('2026-05-21T00:00:00.000Z', 'acct-a', NULL)," +
          "('2026-05-25T00:00:00.000Z', 'acct-b', 'acct-a')",
      ).run()
    })
    seedSession({ sessionId: 'pre', startedAt: '2026-05-20T12:00:00.000Z' })
    seedSession({ sessionId: 'mid', startedAt: '2026-05-23T12:00:00.000Z' })
    seedSession({ sessionId: 'late', startedAt: '2026-05-26T12:00:00.000Z' })

    const result = listSessions({ db, range: '30d', page: 1, limit: 10 })
    const byId = new Map(
      z
        .array(SessionSchema)
        .parse(result.sessions)
        .map((session) => [session.session_id, session.account_id]),
    )
    expect(byId.get('pre')).toBeNull()
    expect(byId.get('mid')).toBe('acct-a')
    expect(byId.get('late')).toBe('acct-b')
  })

  // Tag-filter coverage for the json_each + AND-semantics path. The
  // defineQuery migration rewrote the original dynamic-placeholder IN list
  // (`IN (?, ?, ?)`) into a static `IN (SELECT value FROM json_each($json))`
  // — these tests pin the behaviour so future schema changes can't drift.
  describe('tag filter (AND semantics via json_each)', () => {
    function seedTag(slug: string): string {
      // tag_id is a TEXT primary key in `ops_tags` (UUID-shaped per
      // production), so we generate one rather than relying on
      // lastInsertRowid.
      const tagId = crypto.randomUUID()
      execWrite(db, () =>
        db
          .prepare(
            "INSERT INTO ops_tags (tag_id, name, slug, color, created_at) VALUES (?, ?, ?, '#cccccc', ?)",
          )
          .run(tagId, slug, slug, new Date().toISOString()),
      )
      return tagId
    }
    function attachTag(sessionId: string, tagId: string): void {
      execWrite(db, () => {
        db.prepare(
          'INSERT INTO ops_session_tags (session_id, tag_id, created_at) VALUES (?, ?, ?)',
        ).run(sessionId, tagId, new Date().toISOString())
      })
    }

    test('returns only sessions possessing ALL requested tags (AND, not OR)', () => {
      const alphaId = seedTag('alpha')
      const betaId = seedTag('beta')
      seedSession({ sessionId: 'has-alpha-only' })
      attachTag('has-alpha-only', alphaId)
      seedSession({ sessionId: 'has-both' })
      attachTag('has-both', alphaId)
      attachTag('has-both', betaId)
      seedSession({ sessionId: 'has-beta-only' })
      attachTag('has-beta-only', betaId)

      const result = listSessions({
        db,
        range: '30d',
        page: 1,
        limit: 50,
        tagSlugs: ['alpha', 'beta'],
      })

      expect(result.total).toBe(1)
      const [matched] = z.array(SessionSchema).parse(result.sessions)
      expect(matched?.session_id).toBe('has-both')
    })

    test('matches sessions with extra tags beyond the requested set', () => {
      const alphaId = seedTag('alpha')
      const gammaId = seedTag('gamma')
      seedSession({ sessionId: 'superset' })
      attachTag('superset', alphaId)
      attachTag('superset', gammaId)

      const result = listSessions({
        db,
        range: '30d',
        page: 1,
        limit: 50,
        tagSlugs: ['alpha'],
      })

      expect(result.total).toBe(1)
      const [matched] = z.array(SessionSchema).parse(result.sessions)
      expect(matched?.session_id).toBe('superset')
    })

    test('empty tagSlugs disables filtering (returns all sessions)', () => {
      seedSession({ sessionId: 'untagged-1' })
      seedSession({ sessionId: 'untagged-2' })

      const noTagsParam = listSessions({
        db,
        range: '30d',
        page: 1,
        limit: 50,
      })
      const emptyArray = listSessions({
        db,
        range: '30d',
        page: 1,
        limit: 50,
        tagSlugs: [],
      })

      expect(noTagsParam.total).toBe(2)
      expect(emptyArray.total).toBe(2)
    })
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
