import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { cleanup, renderHook } from '@testing-library/react'
import { useMainSectionsState } from '../src/hooks/useMainSectionsState'
import type { MainSection } from '../src/lib/main-sections'

// Mirrors the production key in useMainSectionsState.ts (a fresh
// namespace, not the shared cc:magpie-grid-v2: prefix). Hardcoded here the
// same way use-manifest-state.test.tsx hardcodes its prefix.
const MAIN_SECTIONS_STORAGE_KEY = 'cc:magpie-main-v1:sections'

beforeEach((): void => {
  window.localStorage.clear()
})

afterEach((): void => {
  cleanup()
  window.localStorage.clear()
})

/** Two relocatable sections used as the seeded defaults under test. */
const DEFAULTS: readonly MainSection[] = [
  {
    id: 'alpha',
    header: 'Alpha',
    draggable: true,
    stretch: true,
    cards: [
      { id: 'c1', colSpan: 3 },
      { id: 'c2', colSpan: 3 },
    ],
  },
  {
    id: 'beta',
    header: 'Beta',
    draggable: true,
    stretch: true,
    cards: [{ id: 'c3', colSpan: 6 }],
  },
]

/** Counts how many sections hold a given card id (1 = invariant intact). */
function occurrencesOf(sections: readonly MainSection[], cardId: string): number {
  let count = 0
  for (const section of sections) {
    for (const card of section.cards) {
      if (card.id === cardId) count += 1
    }
  }
  return count
}

/**
 * Seeds localStorage with a stored section layout, then renders
 * {@link useMainSectionsState} over the shared {@link DEFAULTS} and
 * returns the merged sections (the first tuple element). Every
 * membership-preserving-merge case follows this exact shape — write a
 * `stored` layout, mount the hook against the same defaults, read the
 * merged result — differing only in the stored layout and which
 * invariant it then asserts.
 *
 * @param stored - The persisted section layout to seed before mounting.
 * @returns The merged sections the hook resolves on first render.
 */
function seedAndRenderMainSections(
  stored: readonly MainSection[],
): readonly MainSection[] {
  window.localStorage.setItem(
    MAIN_SECTIONS_STORAGE_KEY,
    JSON.stringify(stored),
  )
  const { result } = renderHook(() => useMainSectionsState(DEFAULTS))
  const [sections] = result.current
  return sections
}

describe('useMainSectionsState — membership-preserving merge (#354)', () => {
  test('a relocated card is NOT duplicated back into its default section on reload', () => {
    // Stored state simulates the user having moved c1 from alpha -> beta.
    const stored: MainSection[] = [
      { ...DEFAULTS[0], cards: [{ id: 'c2', colSpan: 3 }] },
      {
        ...DEFAULTS[1],
        cards: [
          { id: 'c3', colSpan: 6 },
          { id: 'c1', colSpan: 3 },
        ],
      },
    ]
    const sections = seedAndRenderMainSections(stored)
    // The whole-layout fix: c1 stays only in beta — the default back-fill
    // must NOT re-add it to alpha just because alpha "is missing a default
    // card". Pre-fix this returned 2.
    expect(occurrencesOf(sections, 'c1')).toBe(1)
    expect(
      sections.find((section) => section.id === 'beta')?.cards.map((c) => c.id),
    ).toEqual(['c3', 'c1'])
  })

  test('a genuinely-new default card (absent from the store) is placed once', () => {
    // Store predates c2 being added to alpha's defaults.
    const stored: MainSection[] = [
      { ...DEFAULTS[0], cards: [{ id: 'c1', colSpan: 3 }] },
      { ...DEFAULTS[1] },
    ]
    const sections = seedAndRenderMainSections(stored)
    // c2 is unknown to the store → back-filled into its default section once.
    expect(occurrencesOf(sections, 'c2')).toBe(1)
    expect(
      sections.find((section) => section.id === 'alpha')?.cards.map((c) => c.id),
    ).toEqual(['c1', 'c2'])
  })

  test('a deleted default section is not resurrected when its cards live elsewhere', () => {
    // User deleted beta; its card c3 was parked in Unplaced.
    const stored: MainSection[] = [
      { ...DEFAULTS[0] },
      {
        id: 'unplaced',
        header: 'Unplaced',
        draggable: true,
        stretch: true,
        cards: [{ id: 'c3', colSpan: 6 }],
      },
    ]
    const sections = seedAndRenderMainSections(stored)
    // beta contributes no NEW cards (c3 is already placed in Unplaced) → it
    // must not be re-appended as an empty zombie section.
    expect(sections.find((section) => section.id === 'beta')).toBeUndefined()
    expect(occurrencesOf(sections, 'c3')).toBe(1)
  })
})
