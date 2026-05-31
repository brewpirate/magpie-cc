import { describe, expect, test } from 'bun:test'
import {
  addSection,
  deleteSection,
  type MainSection,
  moveCardBetweenSections,
  renameSection,
  reorderSection,
  UNPLACED_SECTION_ID,
} from '../src/lib/main-sections'

/**
 * A small three-section fixture: two relocatable sections (`alpha`,
 * `beta`) and a Live-style explicitly-placed section (`live`,
 * draggable:false). Card configs carry a distinguishing field
 * (`minColSpan`) so the move tests can assert the WHOLE config is
 * preserved, not just the id.
 */
function makeFixture(): MainSection[] {
  return [
    {
      id: 'alpha',
      header: 'Alpha',
      draggable: true,
      stretch: true,
      cards: [
        { id: 'c1', colSpan: 3, minColSpan: 3 },
        { id: 'c2', colSpan: 3, minColSpan: 3 },
      ],
    },
    {
      id: 'beta',
      header: 'Beta',
      draggable: true,
      stretch: true,
      cards: [{ id: 'c3', colSpan: 6, minColSpan: 4 }],
    },
    {
      id: 'live',
      header: 'Live',
      draggable: false,
      stretch: false,
      cards: [{ id: 'c4', colSpan: 3, colStart: 1, rowStart: 1 }],
    },
  ]
}

/** Total card count across all sections — the "no pool id lost" invariant. */
function totalCards(sections: readonly MainSection[]): number {
  return sections.reduce((sum, section) => sum + section.cards.length, 0)
}

describe('moveCardBetweenSections', () => {
  test('moves a card between sections, preserving its full config', () => {
    const before = makeFixture()
    const after = moveCardBetweenSections({
      sections: before,
      cardId: 'c1',
      fromSectionId: 'alpha',
      toSectionId: 'beta',
      toIndex: 1,
    })
    const alpha = after.find((section) => section.id === 'alpha')
    const beta = after.find((section) => section.id === 'beta')
    expect(alpha?.cards.map((card) => card.id)).toEqual(['c2'])
    // Inserted at index 1 (after the existing c3), config intact.
    expect(beta?.cards.map((card) => card.id)).toEqual(['c3', 'c1'])
    expect(beta?.cards.find((card) => card.id === 'c1')).toEqual({
      id: 'c1',
      colSpan: 3,
      minColSpan: 3,
    })
  })

  test('does not mutate the input array', () => {
    const before = makeFixture()
    const snapshot = JSON.stringify(before)
    moveCardBetweenSections({
      sections: before,
      cardId: 'c1',
      fromSectionId: 'alpha',
      toSectionId: 'beta',
      toIndex: 0,
    })
    expect(JSON.stringify(before)).toEqual(snapshot)
  })

  test('clamps an out-of-range index to the end of the target', () => {
    const after = moveCardBetweenSections({
      sections: makeFixture(),
      cardId: 'c1',
      fromSectionId: 'alpha',
      toSectionId: 'beta',
      toIndex: 999,
    })
    const beta = after.find((section) => section.id === 'beta')
    expect(beta?.cards.map((card) => card.id)).toEqual(['c3', 'c1'])
  })

  test('is a no-op when source and target are the same section', () => {
    const before = makeFixture()
    const after = moveCardBetweenSections({
      sections: before,
      cardId: 'c1',
      fromSectionId: 'alpha',
      toSectionId: 'alpha',
      toIndex: 0,
    })
    expect(after.map((section) => section.cards.map((card) => card.id))).toEqual(
      before.map((section) => section.cards.map((card) => card.id)),
    )
  })

  test('is a no-op when the card is not found in the source section', () => {
    const before = makeFixture()
    const after = moveCardBetweenSections({
      sections: before,
      cardId: 'does-not-exist',
      fromSectionId: 'alpha',
      toSectionId: 'beta',
      toIndex: 0,
    })
    expect(totalCards(after)).toBe(totalCards(before))
  })
})

describe('reorderSection', () => {
  test('moves a section up one step', () => {
    const after = reorderSection({
      sections: makeFixture(),
      sectionId: 'beta',
      direction: 'up',
    })
    expect(after.map((section) => section.id)).toEqual(['beta', 'alpha', 'live'])
  })

  test('moves a section down one step', () => {
    const after = reorderSection({
      sections: makeFixture(),
      sectionId: 'alpha',
      direction: 'down',
    })
    expect(after.map((section) => section.id)).toEqual(['beta', 'alpha', 'live'])
  })

  test('is a no-op at the top boundary', () => {
    const after = reorderSection({
      sections: makeFixture(),
      sectionId: 'alpha',
      direction: 'up',
    })
    expect(after.map((section) => section.id)).toEqual(['alpha', 'beta', 'live'])
  })

  test('never moves a section below the pinned Unplaced section', () => {
    const withUnplaced: MainSection[] = [
      ...makeFixture(),
      {
        id: UNPLACED_SECTION_ID,
        header: 'Unplaced',
        draggable: true,
        stretch: true,
        cards: [],
      },
    ]
    // `live` is the last real section; moving it down would swap it past
    // Unplaced — rejected so Unplaced stays last.
    const after = reorderSection({
      sections: withUnplaced,
      sectionId: 'live',
      direction: 'down',
    })
    expect(after.map((section) => section.id)).toEqual([
      'alpha',
      'beta',
      'live',
      UNPLACED_SECTION_ID,
    ])
  })
})

describe('addSection', () => {
  test('appends a new empty section with a fresh deterministic id', () => {
    const after = addSection(makeFixture())
    expect(after).toHaveLength(4)
    const added = after[3]
    expect(added?.id).toBe('section-1')
    expect(added?.cards).toEqual([])
    expect(added?.draggable).toBe(true)
  })

  test('inserts before the Unplaced section so Unplaced stays last', () => {
    const withUnplaced: MainSection[] = [
      ...makeFixture(),
      {
        id: UNPLACED_SECTION_ID,
        header: 'Unplaced',
        draggable: true,
        stretch: true,
        cards: [{ id: 'parked', colSpan: 3 }],
      },
    ]
    const after = addSection(withUnplaced)
    expect(after.map((section) => section.id)).toEqual([
      'alpha',
      'beta',
      'live',
      'section-1',
      UNPLACED_SECTION_ID,
    ])
  })
})

describe('renameSection', () => {
  test('sets the header of the named section only', () => {
    const after = renameSection({
      sections: makeFixture(),
      sectionId: 'beta',
      header: 'Renamed',
    })
    expect(after.find((section) => section.id === 'beta')?.header).toBe(
      'Renamed',
    )
    expect(after.find((section) => section.id === 'alpha')?.header).toBe('Alpha')
  })
})

describe('deleteSection', () => {
  test('parks a deleted section’s cards in Unplaced (no card lost)', () => {
    const before = makeFixture()
    const after = deleteSection({ sections: before, sectionId: 'alpha' })
    expect(after.find((section) => section.id === 'alpha')).toBeUndefined()
    const unplaced = after.find(
      (section) => section.id === UNPLACED_SECTION_ID,
    )
    expect(unplaced?.cards.map((card) => card.id)).toEqual(['c1', 'c2'])
    // Invariant: every pool id still lives in exactly one section.
    expect(totalCards(after)).toBe(totalCards(before))
  })

  test('appends to an existing Unplaced rather than creating a second', () => {
    const withUnplaced: MainSection[] = [
      ...makeFixture(),
      {
        id: UNPLACED_SECTION_ID,
        header: 'Unplaced',
        draggable: true,
        stretch: true,
        cards: [{ id: 'already-parked', colSpan: 3 }],
      },
    ]
    const after = deleteSection({ sections: withUnplaced, sectionId: 'beta' })
    const unplacedSections = after.filter(
      (section) => section.id === UNPLACED_SECTION_ID,
    )
    expect(unplacedSections).toHaveLength(1)
    expect(unplacedSections[0]?.cards.map((card) => card.id)).toEqual([
      'already-parked',
      'c3',
    ])
  })

  test('removes an empty section without creating Unplaced', () => {
    const before: MainSection[] = [
      { id: 'empty', header: 'Empty', draggable: true, stretch: true, cards: [] },
      ...makeFixture(),
    ]
    const after = deleteSection({ sections: before, sectionId: 'empty' })
    expect(after.find((section) => section.id === 'empty')).toBeUndefined()
    expect(
      after.find((section) => section.id === UNPLACED_SECTION_ID),
    ).toBeUndefined()
  })

  test('is a no-op when asked to delete Unplaced itself', () => {
    const withUnplaced: MainSection[] = [
      {
        id: UNPLACED_SECTION_ID,
        header: 'Unplaced',
        draggable: true,
        stretch: true,
        cards: [{ id: 'parked', colSpan: 3 }],
      },
    ]
    const after = deleteSection({
      sections: withUnplaced,
      sectionId: UNPLACED_SECTION_ID,
    })
    expect(after).toHaveLength(1)
    expect(after[0]?.cards.map((card) => card.id)).toEqual(['parked'])
  })
})
