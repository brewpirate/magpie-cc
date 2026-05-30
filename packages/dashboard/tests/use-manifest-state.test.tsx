import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useManifestState } from '../src/hooks/useManifestState'

// Mirrors the production prefix in useManifestState.ts. Bumped to `-v2`
// in #338 (the 12-column migration orphans the old 4-col manifests).
const STORAGE_KEY_PREFIX = 'cc:magpie-grid-v2:'
const TEST_SUFFIX = 'test-key'
const fullKey = STORAGE_KEY_PREFIX + TEST_SUFFIX

beforeEach((): void => {
  window.localStorage.clear()
})

afterEach((): void => {
  cleanup()
  window.localStorage.clear()
})

describe('useManifestState', () => {
  test('returns the defaultManifest when localStorage is empty', () => {
    const defaultManifest = [{ id: 'a', colSpan: 2 as const }]
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest,
      }),
    )
    const [manifest] = result.current
    expect(manifest).toEqual(defaultManifest)
  })

  test('returns the stored manifest when localStorage has a valid entry', () => {
    const stored = [{ id: 'persisted', hidden: true }]
    window.localStorage.setItem(fullKey, JSON.stringify(stored))
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest: [],
      }),
    )
    const [manifest] = result.current
    expect(manifest).toEqual(stored)
  })

  test('setManifest writes through to localStorage', () => {
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest: [],
      }),
    )
    const next = [{ id: 'x', collapsed: true }]
    act(() => {
      result.current[1](next)
    })
    expect(JSON.parse(window.localStorage.getItem(fullKey) ?? '[]')).toEqual(
      next,
    )
  })

  test('merges defaults with stored entries — stored wins on shared id, defaults appended for missing', () => {
    // Stored manifest knows about "old" but not "new"; defaults
    // include both. Result should pick the stored "old" entry AND
    // include the default "new" entry.
    const stored = [{ id: 'old', colSpan: 4 as const }]
    window.localStorage.setItem(fullKey, JSON.stringify(stored))
    const defaultManifest = [
      { id: 'old', colSpan: 1 as const }, // overridden by stored
      { id: 'new', colSpan: 2 as const }, // appended from defaults
    ]
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest,
      }),
    )
    const [manifest] = result.current
    expect(manifest).toEqual([
      { id: 'old', colSpan: 4 },
      { id: 'new', colSpan: 2 },
    ])
  })

  test('falls back to defaultManifest when stored JSON is corrupt', () => {
    window.localStorage.setItem(fullKey, '{ not valid json')
    const defaultManifest = [{ id: 'fallback' }]
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest,
      }),
    )
    const [manifest] = result.current
    expect(manifest).toEqual(defaultManifest)
  })

  test('falls back to defaultManifest when stored value is not an array', () => {
    window.localStorage.setItem(fullKey, '{"id":"single-object"}')
    const defaultManifest = [{ id: 'array-fallback' }]
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest,
      }),
    )
    const [manifest] = result.current
    expect(manifest).toEqual(defaultManifest)
  })

  test('falls back to defaults when stored array contains malformed entries', () => {
    // Entries must have a string `id`. A numeric id breaks the
    // structural check and the whole stored array is rejected.
    window.localStorage.setItem(fullKey, '[{"id":123}]')
    const defaultManifest = [{ id: 'real' }]
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest,
      }),
    )
    const [manifest] = result.current
    expect(manifest).toEqual(defaultManifest)
  })

  test('persists under the cc:magpie-grid-v2: namespace prefix', () => {
    const { result } = renderHook(() =>
      useManifestState({
        storageKey: TEST_SUFFIX,
        defaultManifest: [],
      }),
    )
    act(() => {
      result.current[1]([{ id: 'a' }])
    })
    // The exact composite key must match the documented namespace.
    expect(window.localStorage.getItem(fullKey)).toBe('[{"id":"a"}]')
    // And nothing should land under the bare suffix.
    expect(window.localStorage.getItem(TEST_SUFFIX)).toBeNull()
  })
})
