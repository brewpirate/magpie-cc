import { describe, expect, test } from 'bun:test'

import {
  fmtTokens,
  fmtTokensPrecise,
  projectFolder,
  relativeTime,
} from '../src/lib/format'

describe('projectFolder', () => {
  test('returns the leaf folder name from an absolute path', () => {
    expect(projectFolder('/home/user/helios')).toBe('helios')
    expect(projectFolder('/Users/alice/code/my-project')).toBe('my-project')
  })

  test('returns the input unchanged when there is no slash', () => {
    expect(projectFolder('helios')).toBe('helios')
  })

  test('returns the placeholder for null/undefined/empty input', () => {
    expect(projectFolder(null)).toBe('—')
    expect(projectFolder(undefined)).toBe('—')
    expect(projectFolder('')).toBe('—')
  })

  test('returns "/" for the root path itself', () => {
    expect(projectFolder('/')).toBe('/')
  })

  test('returns "" for paths with a trailing slash', () => {
    expect(projectFolder('/home/user/helios/')).toBe('')
  })

  test('extracts only the final segment when multiple slashes are present', () => {
    expect(projectFolder('/a/b/c/d/e')).toBe('e')
  })
})

describe('fmtTokens', () => {
  test('formats null/undefined as em-dash', () => {
    expect(fmtTokens(null)).toBe('—')
    expect(fmtTokens(undefined)).toBe('—')
  })
  test('returns raw number for sub-K values', () => {
    expect(fmtTokens(0)).toBe('0')
    expect(fmtTokens(42)).toBe('42')
    expect(fmtTokens(999)).toBe('999')
  })
  test('K-tier with no decimals', () => {
    expect(fmtTokens(1000)).toBe('1K')
    expect(fmtTokens(1500)).toBe('2K')
    expect(fmtTokens(999_999)).toBe('1000K')
  })
  test('M-tier with one decimal', () => {
    expect(fmtTokens(1_000_000)).toBe('1.0M')
    expect(fmtTokens(1_234_567)).toBe('1.2M')
  })
})

describe('fmtTokensPrecise', () => {
  test('formats null/undefined as em-dash', () => {
    expect(fmtTokensPrecise(null)).toBe('—')
    expect(fmtTokensPrecise(undefined)).toBe('—')
  })
  test('matches fmtTokens for sub-K values', () => {
    expect(fmtTokensPrecise(0)).toBe('0')
    expect(fmtTokensPrecise(42)).toBe('42')
  })
  test('K-tier keeps one decimal (vs fmtTokens which drops it)', () => {
    expect(fmtTokensPrecise(1500)).toBe('1.5K')
    expect(fmtTokensPrecise(1000)).toBe('1.0K')
    expect(fmtTokens(1500)).toBe('2K') // contrast — the reason this helper exists
  })
  test('M-tier matches fmtTokens (already one decimal)', () => {
    expect(fmtTokensPrecise(1_234_567)).toBe('1.2M')
  })
})

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

describe('relativeTime', () => {
  test('returns the default zeroLabel for null and undefined', () => {
    expect(relativeTime(null)).toBe('—')
    expect(relativeTime(undefined)).toBe('—')
  })

  test('returns a custom zeroLabel when provided', () => {
    expect(relativeTime(null, { zeroLabel: 'never' })).toBe('never')
  })

  test('returns justNowLabel for deltas below the default threshold', () => {
    expect(relativeTime(0)).toBe('just now')
    expect(relativeTime(30 * SECOND)).toBe('just now')
    expect(relativeTime(MINUTE - 1)).toBe('just now')
  })

  test('formats seconds when justNowThresholdMs is 0', () => {
    expect(relativeTime(5 * SECOND, { justNowThresholdMs: 0 })).toBe('5s ago')
    expect(relativeTime(0, { justNowThresholdMs: 0 })).toBe('0s ago')
  })

  test('formats minutes, hours, and days at the default tier boundaries', () => {
    expect(relativeTime(MINUTE)).toBe('1m ago')
    expect(relativeTime(5 * MINUTE)).toBe('5m ago')
    expect(relativeTime(HOUR)).toBe('1h ago')
    expect(relativeTime(3 * HOUR)).toBe('3h ago')
    expect(relativeTime(DAY)).toBe('1d ago')
    expect(relativeTime(2 * DAY)).toBe('2d ago')
  })

  test('maxUnit:"hour" renders multi-day deltas in hours', () => {
    expect(relativeTime(2 * DAY, { maxUnit: 'hour' })).toBe('48h ago')
  })

  test('maxUnit:"minute" renders multi-hour deltas in minutes', () => {
    expect(relativeTime(2 * HOUR, { maxUnit: 'minute' })).toBe('120m ago')
  })

  test('omits the suffix when empty', () => {
    expect(
      relativeTime(5 * SECOND, { suffix: '', justNowThresholdMs: 0 }),
    ).toBe('5s')
    expect(relativeTime(2 * MINUTE, { suffix: '' })).toBe('2m')
  })

  test('SystemHealthStrip combo (maxUnit hour, default just-now)', () => {
    expect(relativeTime(30 * SECOND, { maxUnit: 'hour' })).toBe('just now')
    expect(relativeTime(5 * MINUTE, { maxUnit: 'hour' })).toBe('5m ago')
    expect(relativeTime(2 * DAY, { maxUnit: 'hour' })).toBe('48h ago')
  })

  test('ClaudeStatusCard combo (never / just now <5s / max minute)', () => {
    const opts = {
      zeroLabel: 'never',
      justNowThresholdMs: 5 * SECOND,
      maxUnit: 'minute' as const,
    }
    expect(relativeTime(null, opts)).toBe('never')
    expect(relativeTime(3 * SECOND, opts)).toBe('just now')
    expect(relativeTime(10 * SECOND, opts)).toBe('10s ago')
    expect(relativeTime(3 * HOUR, opts)).toBe('180m ago')
  })

  test('TopSessionsTable combo (no suffix, no just-now tier)', () => {
    const opts = { suffix: '', justNowThresholdMs: 0 }
    expect(relativeTime(null, opts)).toBe('—')
    expect(relativeTime(5 * SECOND, opts)).toBe('5s')
    expect(relativeTime(5 * MINUTE, opts)).toBe('5m')
    expect(relativeTime(5 * HOUR, opts)).toBe('5h')
    expect(relativeTime(5 * DAY, opts)).toBe('5d')
  })

  test('negative deltas (future timestamps) always hit the just-now tier', () => {
    // Documented edge case: deltaMs < justNowThresholdMs is true for any
    // negative delta regardless of threshold, including threshold = 0.
    expect(relativeTime(-1)).toBe('just now')
    expect(relativeTime(-1, { justNowThresholdMs: 0 })).toBe('just now')
    expect(relativeTime(-1_000_000, { justNowLabel: 'in the future' })).toBe(
      'in the future',
    )
  })
})

