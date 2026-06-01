import { describe, expect, test } from 'bun:test'
import {
  isCardVisibleInSections,
  type MainSection,
  setCardHiddenInSections,
} from '../src/lib/main-sections'

// A small two-section fixture: one visible card, one already-hidden card.
function fixture(): MainSection[] {
  return [
    {
      id: 'metrics',
      header: 'Metrics',
      draggable: true,
      stretch: true,
      cards: [
        { id: 'cache-efficiency', colSpan: 3, rowSpan: 1, minColSpan: 3 },
        {
          id: 'productivity',
          colSpan: 3,
          rowSpan: 1,
          minColSpan: 3,
          hidden: true,
        },
      ],
    },
    {
      id: 'outcomes',
      header: 'Outcomes',
      draggable: true,
      stretch: true,
      cards: [{ id: 'session-outcomes', colSpan: 6, rowSpan: 1, minColSpan: 4 }],
    },
  ]
}

describe('isCardVisibleInSections', () => {
  test('true for a card present and not hidden', () => {
    expect(isCardVisibleInSections(fixture(), 'cache-efficiency')).toBe(true)
  })

  test('false for a card present but hidden', () => {
    expect(isCardVisibleInSections(fixture(), 'productivity')).toBe(false)
  })

  test('false for a card not on the page at all', () => {
    expect(isCardVisibleInSections(fixture(), 'not-placed')).toBe(false)
  })

  test('finds a card in any section, not just the first', () => {
    expect(isCardVisibleInSections(fixture(), 'session-outcomes')).toBe(true)
  })
})

describe('setCardHiddenInSections', () => {
  test('hides a visible card in place (sets hidden:true)', () => {
    const next = setCardHiddenInSections({
      sections: fixture(),
      cardKey: 'cache-efficiency',
      hidden: true,
    })
    expect(isCardVisibleInSections(next, 'cache-efficiency')).toBe(false)
    // The card stays in its section — this is what avoids resurrection.
    const metrics = next.find((section) => section.id === 'metrics')
    expect(metrics?.cards.some((card) => card.id === 'cache-efficiency')).toBe(
      true,
    )
  })

  test('restores a hidden card (sets hidden:false)', () => {
    const next = setCardHiddenInSections({
      sections: fixture(),
      cardKey: 'productivity',
      hidden: false,
    })
    expect(isCardVisibleInSections(next, 'productivity')).toBe(true)
  })

  test('preserves the card’s other fields (colSpan, minColSpan)', () => {
    const next = setCardHiddenInSections({
      sections: fixture(),
      cardKey: 'cache-efficiency',
      hidden: true,
    })
    const metrics = next.find((section) => section.id === 'metrics')
    const card = metrics?.cards.find((entry) => entry.id === 'cache-efficiency')
    expect(card?.colSpan).toBe(3)
    expect(card?.minColSpan).toBe(3)
  })

  test('is a no-op for an unknown card id', () => {
    const sections = fixture()
    const next = setCardHiddenInSections({
      sections,
      cardKey: 'not-placed',
      hidden: true,
    })
    expect(next).toEqual(sections)
  })

  test('does not mutate the input section list', () => {
    const sections = fixture()
    setCardHiddenInSections({
      sections,
      cardKey: 'cache-efficiency',
      hidden: true,
    })
    // Original still shows cache-efficiency visible.
    expect(isCardVisibleInSections(sections, 'cache-efficiency')).toBe(true)
  })

  test('leaves other sections untouched', () => {
    const sections = fixture()
    const next = setCardHiddenInSections({
      sections,
      cardKey: 'cache-efficiency',
      hidden: true,
    })
    const outcomesBefore = sections.find((section) => section.id === 'outcomes')
    const outcomesAfter = next.find((section) => section.id === 'outcomes')
    // Untouched section is referentially identical (map returns it as-is).
    expect(outcomesAfter).toBe(outcomesBefore)
  })
})
