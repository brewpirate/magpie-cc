import { useCallback, useRef, useState } from 'react'
import type { MainSection } from '@/lib/main-sections'

/**
 * localStorage key for the Main (`/`) page's section layout.
 *
 * **Deliberately a fresh namespace, not a bump of `useManifestState`'s
 * `cc:magpie-grid-v2:` prefix.** That prefix is shared by eight other
 * routes (activity, tokens, skills, projects, tasks, sessions, the dev
 * demo); bumping it would orphan every page's saved layout. The Main
 * page changed shape (seven per-section manifests → one section list),
 * so it gets its own key here. The old `cc:magpie-grid-v2:main-*`
 * entries are simply never read again — harmless orphans, no migration
 * needed.
 */
const MAIN_SECTIONS_STORAGE_KEY = 'cc:magpie-main-v1:sections'

/**
 * Narrow structural check for one persisted {@link MainSection}. Mirrors
 * {@link useManifestState}'s tolerant-parse posture: validate just enough
 * to trust the shape (string `id` + `header`, an array of card objects
 * each with a string `id`), let unknown/optional fields pass. A corrupt
 * entry falls back to defaults rather than crashing the dashboard.
 */
function isWellFormedSection(value: unknown): value is MainSection {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as {
    id?: unknown
    header?: unknown
    cards?: unknown
  }
  if (typeof candidate.id !== 'string') return false
  if (typeof candidate.header !== 'string') return false
  if (!Array.isArray(candidate.cards)) return false
  return candidate.cards.every(
    (card) =>
      typeof card === 'object' &&
      card !== null &&
      typeof (card as { id?: unknown }).id === 'string',
  )
}

/**
 * Reads the persisted Main-page section list. Returns `null` when
 * nothing is stored, the JSON is corrupt, or the shape doesn't match an
 * array of well-formed sections — every failure mode falls back to the
 * caller's defaults.
 */
function readPersistedSections(): readonly MainSection[] | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(MAIN_SECTIONS_STORAGE_KEY)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    if (!parsed.every(isWellFormedSection)) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Merges a stored section list with the seeded defaults so a user's saved
 * layout survives additions to {@link DEFAULT_MAIN_SECTIONS}.
 *
 * **Persisted membership is authoritative.** The stored layout decides
 * which section owns each card and in what order. Default back-fill only
 * *places genuinely-new pool ids* — cards that were added to
 * `DEFAULT_MAIN_SECTIONS` in a later release and that the stored layout
 * has never seen — into their default section (appending a brand-new
 * default section wholesale when the store doesn't have it). It never
 * re-adds an id that already lives *somewhere* in the store.
 *
 * That "somewhere, not just this section" guard is the #354 fix: once
 * cross-section drag (and section delete) can move a card out of its
 * default section, a per-section back-fill ("this section is missing a
 * default card → re-append it") would re-introduce the card under its
 * original default section on reload, leaving it in TWO sections — a
 * duplicate React key and a duplicate dnd-kit sortable id. Keying the
 * guard on the whole stored layout keeps the invariant "every pool id
 * lives in exactly one section's cards[]" across reloads.
 */
function mergeSectionsWithDefaults(
  stored: readonly MainSection[],
  defaults: readonly MainSection[],
): MainSection[] {
  // Every card id that already lives somewhere in the stored layout.
  // Back-fill consults this so a relocated card is never re-placed under
  // its original default section.
  const placedCardIds = new Set<string>()
  for (const storedSection of stored) {
    for (const card of storedSection.cards) placedCardIds.add(card.id)
  }
  const storedById = new Map<string, MainSection>(
    stored.map((section) => [section.id, section]),
  )

  const merged: MainSection[] = stored.map((storedSection) => {
    const defaultSection = defaults.find(
      (candidate) => candidate.id === storedSection.id,
    )
    if (defaultSection === undefined) return storedSection
    // Append only default cards whose id is not already placed ANYWHERE in
    // the stored layout (not merely "missing from this section"). A card
    // the user dragged elsewhere stays where they put it.
    const newCards = defaultSection.cards.filter(
      (card) => !placedCardIds.has(card.id),
    )
    if (newCards.length === 0) return storedSection
    for (const card of newCards) placedCardIds.add(card.id)
    return {
      ...storedSection,
      cards: [...storedSection.cards, ...newCards],
    }
  })

  // Append brand-new default SECTIONS the store doesn't know about, but
  // filter their cards to genuinely-new ids: a card listed under this
  // default section may already have been relocated by the user into a
  // stored section, in which case it must NOT reappear here.
  //
  // A missing default section that contributes ZERO new cards is NOT
  // resurrected: that is a section the user deleted (its cards were parked
  // in Unplaced or moved away, so they're already placed). Re-appending it
  // would bring back an empty zombie section on every reload. Only a
  // genuinely-new release section (with at least one unplaced card) is
  // appended.
  for (const defaultSection of defaults) {
    if (storedById.has(defaultSection.id)) continue
    const newCards = defaultSection.cards.filter(
      (card) => !placedCardIds.has(card.id),
    )
    if (newCards.length === 0) continue
    for (const card of newCards) placedCardIds.add(card.id)
    merged.push({ ...defaultSection, cards: newCards })
  }

  return merged
}

/**
 * Writes the section list to localStorage. Best-effort — quota /
 * disabled-storage errors are swallowed so persistence never breaks
 * rendering (the in-memory state stays correct for the session).
 */
function writePersistedSections(sections: readonly MainSection[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      MAIN_SECTIONS_STORAGE_KEY,
      JSON.stringify(sections),
    )
  } catch {
    // Disabled / quota-exceeded localStorage shouldn't break the page.
  }
}

/**
 * Tuple shape returned by {@link useMainSectionsState}. Mirrors
 * `useState`'s `[value, setValue]` so call sites read naturally.
 */
export type UseMainSectionsStateReturn = readonly [
  readonly MainSection[],
  (next: readonly MainSection[]) => void,
]

/**
 * Persistent state for the Main (`/`) page's section layout, backed by
 * localStorage under {@link MAIN_SECTIONS_STORAGE_KEY}. The
 * `[sections, setSections]` pair is the single source of truth for the
 * page: section order + headers, each card's section membership, spans,
 * pins, collapse/hide state.
 *
 * On mount: read the stored list, merge with `defaultSections`, seed
 * React state with the result. On change: write through to localStorage
 * (best-effort).
 *
 * @param defaultSections - The seeded layout used when nothing is stored
 *   and as the source of newly-added sections/cards on merge.
 */
export function useMainSectionsState(
  defaultSections: readonly MainSection[],
): UseMainSectionsStateReturn {
  // Stable reference to defaults so the merge-on-mount initializer
  // captures the first array and doesn't churn across renders.
  const defaultsRef = useRef(defaultSections)

  const [sections, setSectionsInternal] = useState<readonly MainSection[]>(
    () => {
      const persisted = readPersistedSections()
      if (persisted === null) return defaultsRef.current
      return mergeSectionsWithDefaults(persisted, defaultsRef.current)
    },
  )

  // Single setter that writes through to localStorage. useCallback keeps
  // the identity stable so memoised children don't re-render spuriously.
  const setSections = useCallback((next: readonly MainSection[]): void => {
    setSectionsInternal(next)
    writePersistedSections(next)
  }, [])

  return [sections, setSections] as const
}
