import { describe, expect, test } from 'bun:test'
import { CARD_REGISTRY } from '../src/lib/card-registry'
import { DEFAULT_MAIN_SECTIONS } from '../src/lib/main-sections'

/**
 * Every card id placed on the Main page by DEFAULT_MAIN_SECTIONS, flattened
 * across all sections. This is the set the registry must cover for the
 * registry-driven card pool (`buildMainCardPool`) to render every section's
 * cards.
 */
function mainPageCardIds(): string[] {
  const ids: string[] = []
  for (const section of DEFAULT_MAIN_SECTIONS) {
    for (const card of section.cards) {
      ids.push(card.id)
    }
  }
  return ids
}

describe('CARD_REGISTRY — covers the Main page (#338 Slice 1)', () => {
  test('every Main-page card id has a registry entry', () => {
    for (const cardId of mainPageCardIds()) {
      expect(CARD_REGISTRY[cardId]).toBeDefined()
    }
  })

  test('each entry’s cardKey equals its map key (no copy-paste drift)', () => {
    for (const [key, definition] of Object.entries(CARD_REGISTRY)) {
      expect(definition.cardKey).toBe(key)
    }
  })

  test('registry key set equals the Main-page id set (no orphan, none missing)', () => {
    // The pool is built from the registry; a registry entry with no home in
    // the sections (orphan) or a section card with no registry entry
    // (missing) would both be bugs the moment a later slice renders from
    // the registry. Slice 1 keeps them in lockstep.
    const registryKeys = Object.keys(CARD_REGISTRY).sort()
    const sectionIds = Array.from(new Set(mainPageCardIds())).sort()
    expect(registryKeys).toEqual(sectionIds)
  })

  test('every entry carries a non-empty title and a category', () => {
    for (const definition of Object.values(CARD_REGISTRY)) {
      expect(definition.title.length).toBeGreaterThan(0)
      expect(definition.category.length).toBeGreaterThan(0)
    }
  })
})
