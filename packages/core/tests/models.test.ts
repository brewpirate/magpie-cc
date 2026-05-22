import { describe, expect, test } from 'bun:test'
import {
  canonicalizeModelId,
  computeModelCostUsd,
  DEFAULT_MODEL_PRICING,
  lookupModelPricing,
  MODEL_PRICING,
} from '../src/models'

describe('canonicalizeModelId', () => {
  test('strips a -YYYYMMDD datestamp suffix', () => {
    expect(canonicalizeModelId('claude-sonnet-4-6-20250101')).toBe(
      'claude-sonnet-4-6',
    )
  })

  test('canonicalizes [1m] instance suffix (regression: dashboard mis-priced opus-4-7[1m] as sonnet)', () => {
    expect(canonicalizeModelId('claude-opus-4-7[1m]')).toBe('claude-opus-4-7')
    expect(lookupModelPricing('claude-opus-4-7[1m]')?.input).toBe(15)
  })

  test('strips a combined datestamp + instance suffix fully', () => {
    // Instance suffix is stripped before the datestamp so the trailing `]`
    // doesn't block the datestamp regex.
    expect(canonicalizeModelId('claude-opus-4-7-20251001[1m]')).toBe(
      'claude-opus-4-7',
    )
  })

  test('leaves an already-canonical id untouched', () => {
    expect(canonicalizeModelId('claude-haiku-4-5')).toBe('claude-haiku-4-5')
  })
})

describe('lookupModelPricing', () => {
  test('returns null for an unknown model', () => {
    expect(lookupModelPricing('gpt-4')).toBeNull()
  })

  test('haiku-4-5 carries Anthropic-published rates (1/5/1.25/0.10)', () => {
    expect(MODEL_PRICING['claude-haiku-4-5']).toEqual({
      input: 1,
      output: 5,
      cacheWrite: 1.25,
      cacheRead: 0.1,
    })
  })
})

describe('computeModelCostUsd', () => {
  test('returns null for a null model', () => {
    expect(
      computeModelCostUsd({
        model: null,
        inputTokens: 1000,
        outputTokens: 1000,
        cacheCreateTokens: 0,
        cacheReadTokens: 0,
      }),
    ).toBeNull()
  })

  test('returns null for an unknown model rather than guessing', () => {
    expect(
      computeModelCostUsd({
        model: 'mystery-model',
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
        cacheCreateTokens: 0,
        cacheReadTokens: 0,
      }),
    ).toBeNull()
  })

  test('computes opus-4-7 cost across all four token classes, rounded to 4 decimals', () => {
    // 1M input @15 + 1M output @75 + 1M cacheWrite @18.75 + 1M cacheRead @1.5
    const cost = computeModelCostUsd({
      model: 'claude-opus-4-7',
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheCreateTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
    })
    expect(cost).toBe(15 + 75 + 18.75 + 1.5)
  })

  test('canonicalizes the instance suffix before pricing', () => {
    const withSuffix = computeModelCostUsd({
      model: 'claude-opus-4-7[1m]',
      inputTokens: 1_000_000,
      outputTokens: 0,
      cacheCreateTokens: 0,
      cacheReadTokens: 0,
    })
    expect(withSuffix).toBe(15)
  })

  test('rounds to 4 decimal places', () => {
    // 333 input tokens @ haiku 1/MTok = 0.000333 → already 4dp; use a value
    // that would need rounding: 1234567 input @ haiku = 1.234567 → 1.2346
    const cost = computeModelCostUsd({
      model: 'claude-haiku-4-5',
      inputTokens: 1_234_567,
      outputTokens: 0,
      cacheCreateTokens: 0,
      cacheReadTokens: 0,
    })
    expect(cost).toBe(1.2346)
  })
})

describe('DEFAULT_MODEL_PRICING', () => {
  test('matches the sonnet-tier rate (dashboard fallback estimate)', () => {
    expect(DEFAULT_MODEL_PRICING).toEqual(MODEL_PRICING['claude-sonnet-4-6']!)
  })
})
