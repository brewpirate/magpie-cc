import { describe, expect, test } from 'bun:test'
import {
  CACHE_REGRESSION_ALERT_PP,
  CACHE_REGRESSION_WARN_PP,
  classifyCacheRegression,
} from '../lib/queries/cache-regression'

describe('classifyCacheRegression', () => {
  test('empty trailing history reads as ok with median 0', () => {
    const result = classifyCacheRegression([], 0.8)
    expect(result.median).toBe(0)
    // deltaPp = (0.8 - 0) * 100 = 80, which is well above the warn band
    expect(result.severity).toBe('ok')
  })

  test('today at or above the median is ok', () => {
    expect(classifyCacheRegression([0.5], 0.5).severity).toBe('ok')
    expect(classifyCacheRegression([0.5], 0.6).severity).toBe('ok')
  })

  test('a clear ~15pp drop is warn (between warn and alert bands)', () => {
    const result = classifyCacheRegression([0.5], 0.35)
    expect(result.severity).toBe('warn')
    expect(result.deltaPp).toBeCloseTo(-15, 6)
  })

  test('a clear ~30pp drop is alert', () => {
    const result = classifyCacheRegression([0.5], 0.2)
    expect(result.severity).toBe('alert')
    expect(result.deltaPp).toBeCloseTo(-30, 6)
  })

  test('median of an odd-length set is the middle element', () => {
    // sorted [0.1, 0.3, 0.9] → index floor(3/2) = 1 → 0.3
    expect(classifyCacheRegression([0.9, 0.1, 0.3], 0.3).median).toBe(0.3)
  })

  test('median of an even-length set is the upper-middle element', () => {
    // sorted [0.2, 0.8] → index floor(2/2) = 1 → 0.8 (preserves prior behavior)
    expect(classifyCacheRegression([0.8, 0.2], 0.8).median).toBe(0.8)
  })

  test('input order does not affect the result (sorted internally)', () => {
    const ascending = classifyCacheRegression([0.1, 0.3, 0.9], 0.3)
    const descending = classifyCacheRegression([0.9, 0.3, 0.1], 0.3)
    expect(ascending).toEqual(descending)
  })

  test('threshold constants define the alert/warn bands', () => {
    expect(CACHE_REGRESSION_ALERT_PP).toBe(-20)
    expect(CACHE_REGRESSION_WARN_PP).toBe(-10)
  })
})
