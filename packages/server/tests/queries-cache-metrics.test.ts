import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { execWrite, newMemoryDb } from '../db'
import { getCacheMetrics } from '../lib/queries/cache-metrics'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

function seed(
  date: string,
  tokens: { input: number; cacheRead: number; cacheCreate: number },
): void {
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO token_usage (date, model, source, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens)
       VALUES (?, 'claude-opus-4-7', 'ide', ?, 0, ?, ?)`,
    ).run(date, tokens.input, tokens.cacheRead, tokens.cacheCreate)
  })
}

describe('getCacheMetrics', () => {
  test('returns hit_rate 0 (not NaN) when token_usage is empty', () => {
    const result = getCacheMetrics(db, '7d')
    expect(result.hit_rate).toBe(0)
    expect(Number.isFinite(result.hit_rate)).toBe(true)
    expect(result.billable_tokens).toBe(0)
    expect(result.low_sample).toBe(true)
    expect(result.daily).toEqual([])
  })

  test('computes hit_rate as cache_read / (input + cache_read + cache_create)', () => {
    const today = (
      db.prepare("SELECT DATE('now','localtime') AS d").get() as { d: string }
    ).d
    seed(today, { input: 1000, cacheRead: 9000, cacheCreate: 0 })

    const result = getCacheMetrics(db, 'today')
    expect(result.billable_tokens).toBe(10_000)
    expect(result.hit_rate).toBeCloseTo(0.9, 5)
    expect(result.low_sample).toBe(false)
  })

  test('flags low_sample when billable tokens are below 10k', () => {
    const today = (
      db.prepare("SELECT DATE('now','localtime') AS d").get() as { d: string }
    ).d
    seed(today, { input: 100, cacheRead: 200, cacheCreate: 0 })

    const result = getCacheMetrics(db, 'today')
    expect(result.billable_tokens).toBe(300)
    expect(result.low_sample).toBe(true)
  })

  test('emits a daily series with per-day hit rates', () => {
    const todayStr = (
      db.prepare("SELECT DATE('now','localtime') AS d").get() as { d: string }
    ).d
    const yesterdayStr = (
      db
        .prepare("SELECT DATE('now','-1 day','localtime') AS d")
        .get() as { d: string }
    ).d

    seed(yesterdayStr, { input: 500, cacheRead: 1500, cacheCreate: 0 })
    seed(todayStr, { input: 1000, cacheRead: 3000, cacheCreate: 0 })

    const result = getCacheMetrics(db, '7d')
    expect(result.daily).toHaveLength(2)
    const yesterdayRow = result.daily.find((r) => r.date === yesterdayStr)
    expect(yesterdayRow?.hit_rate).toBeCloseTo(0.75, 5)
    expect(yesterdayRow?.billable_tokens).toBe(2000)
  })

  test('daily entries with zero billable tokens report hit_rate 0', () => {
    const today = (
      db.prepare("SELECT DATE('now','localtime') AS d").get() as { d: string }
    ).d
    seed(today, { input: 0, cacheRead: 0, cacheCreate: 0 })

    const result = getCacheMetrics(db, 'today')
    expect(result.daily).toHaveLength(1)
    expect(result.daily[0]?.hit_rate).toBe(0)
    expect(Number.isFinite(result.daily[0]?.hit_rate)).toBe(true)
  })
})
