import { describe, expect, test } from 'bun:test'
import type { MagpieCardManifestEntry } from '../src/components/magpie/MagpieCardGrid'
import { CARD_REGISTRY } from '../src/lib/card-registry'
import {
  addCardToManifest,
  manifestContainsCard,
  removeCardFromManifest,
} from '../src/lib/page-manifest'

// A real registry key with a non-1×1 footprint, so the seeding assertions
// actually distinguish "seeded from the registry" from "defaulted to 1×1".
const KNOWN_CARD_KEY = 'tokens-timeline'
const KNOWN_DEFINITION = CARD_REGISTRY[KNOWN_CARD_KEY]

describe('manifestContainsCard', () => {
  test('true when the card id is present', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: 'cache-efficiency' }]
    expect(manifestContainsCard(manifest, 'cache-efficiency')).toBe(true)
  })

  test('false when the card id is absent', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: 'cache-efficiency' }]
    expect(manifestContainsCard(manifest, 'productivity')).toBe(false)
  })

  test('false on an empty manifest', () => {
    expect(manifestContainsCard([], 'cache-efficiency')).toBe(false)
  })
})

describe('addCardToManifest', () => {
  test('appends an entry seeded from the registry default footprint', () => {
    const next = addCardToManifest([], KNOWN_CARD_KEY)
    expect(next).toHaveLength(1)
    const addedEntry = next[0]
    expect(addedEntry?.id).toBe(KNOWN_CARD_KEY)
    // The footprint must come from the registry, not a generic 1×1.
    expect(addedEntry?.colSpan).toBe(KNOWN_DEFINITION?.defaultColSpan)
    expect(addedEntry?.rowSpan).toBe(KNOWN_DEFINITION?.defaultRowSpan)
    expect(addedEntry?.minColSpan).toBe(KNOWN_DEFINITION?.minColSpan)
    expect(addedEntry?.minRowSpan).toBe(KNOWN_DEFINITION?.minRowSpan)
  })

  test('appends to the end, preserving existing order', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: 'cache-efficiency' }]
    const next = addCardToManifest(manifest, 'productivity')
    expect(next.map((entry) => entry.id)).toEqual([
      'cache-efficiency',
      'productivity',
    ])
  })

  test('is idempotent — adding a present card does not duplicate it', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: KNOWN_CARD_KEY }]
    const next = addCardToManifest(manifest, KNOWN_CARD_KEY)
    expect(next).toHaveLength(1)
    expect(next.filter((entry) => entry.id === KNOWN_CARD_KEY)).toHaveLength(1)
  })

  test('is a no-op for an unknown registry key', () => {
    const next = addCardToManifest([], 'not-a-real-card')
    expect(next).toEqual([])
  })

  test('returns a new array — does not mutate the input', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: 'cache-efficiency' }]
    const next = addCardToManifest(manifest, 'productivity')
    expect(next).not.toBe(manifest)
    expect(manifest).toHaveLength(1)
  })
})

describe('removeCardFromManifest', () => {
  test('drops the entry with the matching id', () => {
    const manifest: MagpieCardManifestEntry[] = [
      { id: 'cache-efficiency' },
      { id: 'productivity' },
    ]
    const next = removeCardFromManifest(manifest, 'cache-efficiency')
    expect(next.map((entry) => entry.id)).toEqual(['productivity'])
  })

  test('is a no-op when the id is absent', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: 'cache-efficiency' }]
    const next = removeCardFromManifest(manifest, 'productivity')
    expect(next.map((entry) => entry.id)).toEqual(['cache-efficiency'])
  })

  test('returns a new array — does not mutate the input', () => {
    const manifest: MagpieCardManifestEntry[] = [{ id: 'cache-efficiency' }]
    const next = removeCardFromManifest(manifest, 'cache-efficiency')
    expect(next).not.toBe(manifest)
    expect(manifest).toHaveLength(1)
  })
})

describe('add then remove round-trips cleanly', () => {
  // The behaviour the dynamic page depends on: a card added via the picker and
  // then removed leaves the manifest exactly as it started (no orphan entry
  // that would resurrect on reload).
  test('add(remove(x)) returns to the original set', () => {
    const added = addCardToManifest([], KNOWN_CARD_KEY)
    const removed = removeCardFromManifest(added, KNOWN_CARD_KEY)
    expect(removed).toEqual([])
  })
})
