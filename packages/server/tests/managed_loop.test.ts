import { describe, expect, test } from 'bun:test'
import { INTERVAL_MIN_MS } from '@helios/core'
import { resolveLoopDelayMs } from '../lib/managed-loop'

describe('resolveLoopDelayMs', () => {
  test('returns the configured interval when above the floor', () => {
    expect(resolveLoopDelayMs(() => 5000)).toBe(5000)
  })

  test('clamps a zero interval up to the floor (busy-spin guard)', () => {
    expect(resolveLoopDelayMs(() => 0)).toBe(INTERVAL_MIN_MS)
  })

  test('clamps a sub-floor interval up to the floor', () => {
    expect(resolveLoopDelayMs(() => INTERVAL_MIN_MS - 1)).toBe(INTERVAL_MIN_MS)
  })

  test('re-reads the getter each call (live reschedule, not cached)', () => {
    let current = 5000
    const getIntervalMs = (): number => current
    expect(resolveLoopDelayMs(getIntervalMs)).toBe(5000)
    current = 9000
    expect(resolveLoopDelayMs(getIntervalMs)).toBe(9000)
  })
})
