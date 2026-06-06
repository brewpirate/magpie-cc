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

  test('every Main-page id is a registry key (none missing)', () => {
    // The Main-page pool is built from the registry; a section card with no
    // registry entry (missing) would be a bug the moment the page renders
    // from the registry.
    //
    // NOTE: Slice 1 asserted *equality* (registry == Main-page id set, no
    // orphans). The `/tokens` route conversion (#338) deliberately retired
    // that invariant: the registry now also holds the Tokens-page cards
    // (`tokens-*` keys), so it is the union of every page's cards, not a
    // mirror of the Main page. The remaining direction — every Main-page id
    // has a registry entry — is the one that must still hold for the pool to
    // render, so that's what we assert now.
    const registryKeys = new Set(Object.keys(CARD_REGISTRY))
    for (const cardId of mainPageCardIds()) {
      expect(registryKeys.has(cardId)).toBe(true)
    }
  })

  test('every entry carries a non-empty title and a category', () => {
    for (const definition of Object.values(CARD_REGISTRY)) {
      expect(definition.title.length).toBeGreaterThan(0)
      expect(definition.category.length).toBeGreaterThan(0)
    }
  })
})
