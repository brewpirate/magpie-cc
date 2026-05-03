import { describe, expect, test } from 'bun:test'
import { dateFilterFor, parseRange } from '../lib/daybucket'

describe('dateFilterFor', () => {
  test('today returns equality clause on default timestamp column', () => {
    expect(dateFilterFor('today')).toBe(
      "DATE(timestamp, 'localtime') = DATE('now', 'localtime')",
    )
  })

  test('7d window covers last 7 days inclusive of today', () => {
    expect(dateFilterFor('7d')).toBe(
      "DATE(timestamp, 'localtime') >= DATE('now', '-6 days', 'localtime')",
    )
  })

  test('30d window covers last 30 days inclusive of today', () => {
    expect(dateFilterFor('30d')).toBe(
      "DATE(timestamp, 'localtime') >= DATE('now', '-29 days', 'localtime')",
    )
  })

  test('respects an explicit column name', () => {
    expect(dateFilterFor('7d', 'started_at')).toBe(
      "DATE(started_at, 'localtime') >= DATE('now', '-6 days', 'localtime')",
    )
  })

  test('supports table-aliased column references', () => {
    expect(dateFilterFor('today', 'tc.ts')).toBe(
      "DATE(tc.ts, 'localtime') = DATE('now', 'localtime')",
    )
  })
})

describe('parseRange', () => {
  test('passes through valid range literals', () => {
    expect(parseRange('today')).toBe('today')
    expect(parseRange('7d')).toBe('7d')
    expect(parseRange('30d')).toBe('30d')
  })

  test('falls back to 7d for unknown values', () => {
    expect(parseRange('garbage')).toBe('7d')
    expect(parseRange(undefined)).toBe('7d')
    expect(parseRange(null)).toBe('7d')
    expect(parseRange(42)).toBe('7d')
  })
})
