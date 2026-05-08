import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { execWrite } from 'zqlite'
import { newMemoryDb } from '../db'
import { getTokenUsage } from '../lib/queries/token-usage'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

interface SeedTokenRow {
  date: string
  model: string
  source: string
  input: number
  output: number
  cacheRead: number
  cacheCreate: number
}

function seed(rows: readonly SeedTokenRow[]): void {
  execWrite(db, () => {
    for (const row of rows) {
      db.prepare(
        `INSERT INTO token_usage (date, model, source, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.date,
        row.model,
        row.source,
        row.input,
        row.output,
        row.cacheRead,
        row.cacheCreate,
      )
    }
  })
}

function sqliteLocalDate(offset?: string): string {
  const expr = offset
    ? `DATE('now','${offset}','localtime')`
    : `DATE('now','localtime')`
  return (db.prepare(`SELECT ${expr} AS d`).get() as { d: string }).d
}

describe('getTokenUsage', () => {
  test('returns empty daily list and null totals when no data', () => {
    const result = getTokenUsage(db, '7d')
    expect(result.daily).toEqual([])
    expect(result.totals.input_tokens).toBeNull()
  })

  test('aggregates totals across rows in range', () => {
    const today = sqliteLocalDate()
    seed([
      {
        date: today,
        model: 'claude-opus-4-7',
        source: 'ide',
        input: 100,
        output: 50,
        cacheRead: 30,
        cacheCreate: 10,
      },
      {
        date: today,
        model: 'claude-sonnet-4-6',
        source: 'cli',
        input: 200,
        output: 80,
        cacheRead: 70,
        cacheCreate: 20,
      },
    ])
    const result = getTokenUsage(db, 'today')
    expect(result.totals.input_tokens).toBe(300)
    expect(result.totals.output_tokens).toBe(130)
    expect(result.totals.cache_read_tokens).toBe(100)
    expect(result.totals.cache_create_tokens).toBe(30)
    expect(result.daily).toHaveLength(2)
  })

  test('groups daily rows by date, model, and source', () => {
    const todayStr = sqliteLocalDate()
    const yesterdayStr = sqliteLocalDate('-1 day')
    seed([
      {
        date: todayStr,
        model: 'claude-opus-4-7',
        source: 'ide',
        input: 100,
        output: 0,
        cacheRead: 0,
        cacheCreate: 0,
      },
      {
        date: yesterdayStr,
        model: 'claude-opus-4-7',
        source: 'ide',
        input: 200,
        output: 0,
        cacheRead: 0,
        cacheCreate: 0,
      },
    ])
    const result = getTokenUsage(db, '7d')
    const dates = result.daily.map((row) => row.date)
    expect(dates).toContain(todayStr)
    expect(dates).toContain(yesterdayStr)
  })

  test('excludes rows older than the requested range', () => {
    seed([
      {
        date: '2000-01-01',
        model: 'claude-opus-4-7',
        source: 'ide',
        input: 999,
        output: 0,
        cacheRead: 0,
        cacheCreate: 0,
      },
    ])
    const result = getTokenUsage(db, 'today')
    expect(result.daily).toEqual([])
    expect(result.totals.input_tokens).toBeNull()
  })
})
