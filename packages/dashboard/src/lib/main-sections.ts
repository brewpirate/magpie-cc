import type {
  MagpieCardColSpan,
  MagpieCardSpan,
} from '@/components/magpie/MagpieCard'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import type { StandardRange } from '@/lib/schemas'

/**
 * Fallback column span used only as a last resort when a card config and
 * an incoming manifest entry BOTH omit `colSpan`. In practice this never
 * fires — every {@link MainCardConfig} declares `colSpan` and
 * {@link deriveManifest} always emits it — but `colSpan` is a required
 * field on {@link MainCardConfig}, so the round-trip in
 * {@link applyManifestToSection} needs a concrete value to satisfy the
 * type when both sources are `undefined`. Matches the implicit
 * quarter-width default {@link MagpieCard} itself falls back to.
 */
const MAIN_CARD_FALLBACK_COLSPAN: MagpieCardColSpan = 3

/**
 * Layout + lifecycle metadata for one card on the Main (`/`) page.
 *
 * This is the **grid-visible** home for spans that used to live
 * encapsulated inside card components (e.g. `TokensTimeline` hardcoding
 * `defaultColSpan={12}` on its internal `<MagpieCard>`). Surfacing the
 * span here is what unblocks proportional row-stretch, resize, and
 * cross-section drag: the page owns each card's footprint instead of the
 * component, so the grid can read, clamp, and rewrite it.
 *
 * `colSpan` is the seeded **stretch weight** — when a section stretches,
 * an unpinned card fills its row proportionally to this value. It is NOT
 * a lock. The lock signal is the separate {@link MainCardConfig.pinned}
 * flag, set by the resize action. (This supersedes PR1's "an explicit
 * manifest colSpan means locked" rule — seeding every card's colSpan to
 * make spans grid-visible would otherwise lock every card and make
 * stretch a no-op.)
 */
export interface MainCardConfig {
  /** Matches the card component's `id` prop and its pool key. */
  id: string
  /**
   * Seeded column footprint (1–12) AND the proportional stretch weight.
   * Required so the page always knows every card's width without having
   * to read it back out of an encapsulated component.
   */
  colSpan: MagpieCardColSpan
  /** Row footprint (1–4). Rows are a fixed 240px baseline. */
  rowSpan?: MagpieCardSpan
  /** Explicit column-start (1–12) for sections with hard placement
   *  (today only the Live section). */
  colStart?: MagpieCardColSpan
  /** Explicit row-start (1–4) for sections with hard placement. */
  rowStart?: MagpieCardSpan
  /**
   * Resize floor — the `-` button can't shrink the card below this many
   * columns. Inert until the resize affordance lands; seeded now so the
   * persisted shape is stable from the first version (no second
   * migration when resize ships). Must be `<= colSpan` or the seeded
   * card would start below its own floor.
   */
  minColSpan?: MagpieCardColSpan
  /**
   * Height-resize floor (rows). The height `-` button can't shrink the card
   * below this many rows. Optional (defaults to 1); seeded now so the persisted
   * shape is stable from the first version. Symmetric with `minColSpan` on the
   * row axis. Must be `<= rowSpan` or the card would start below its own floor.
   */
  minRowSpan?: MagpieCardSpan
  /**
   * Set true by the resize action. A pinned card holds its exact
   * `colSpan` during row-stretch; unpinned cards share the row remainder
   * by weight. This is the explicit lock signal — see the type doc above.
   */
  pinned?: boolean
  /** Body hidden, header kept; the grid persists collapse per card. */
  collapsed?: boolean
  /** Omitted from render entirely; restorable via the hidden-cards pill. */
  hidden?: boolean
}

/**
 * One titled section on the Main page. The page renders an ordered list
 * of these; each becomes a `<SectionLabel>` + a `<MagpieCardGrid>`.
 *
 * Section membership is **explicit**: a card belongs to whichever
 * section's `cards` array holds its id. This is the single source of
 * truth that makes cross-section drag a plain array move (id leaves one
 * section's `cards`, joins another's) rather than a multi-store
 * write-through.
 */
export interface MainSection {
  /** Stable id; also the localStorage merge key and React list key. */
  id: string
  /** Heading text shown in the {@link SectionLabel}. */
  header: string
  /**
   * Static hint text (e.g. "now", "all time"). Ignored when
   * {@link MainSection.hintFromRange} is true. Kept as plain text — the
   * range-driven hint must resolve at render against the live range, so
   * it is never frozen into this field. See {@link resolveSectionHint}.
   */
  hint?: string
  /**
   * When true, the section's hint is the live range token (`today`,
   * `7d`, …) resolved at render time, NOT a stored string. Most data
   * sections use this; Live and Highlights use static {@link
   * MainSection.hint} instead.
   */
  hintFromRange?: boolean
  /**
   * Drag-to-rearrange affordance. `false` for sections with explicit
   * grid placement (Live) where `arrayMove` would be a false affordance
   * — the cards are CSS-grid hard-pinned by colStart/rowStart.
   */
  draggable: boolean
  /**
   * When true, the grid stretches each row's unpinned cards to fill 12
   * columns proportionally to their `colSpan` weight. `false` for Live
   * (explicit placement must not be rewritten). Inert until the stretch
   * affordance lands.
   */
  stretch: boolean
  /** Ordered card configs; array order is render order. */
  cards: MainCardConfig[]
}

/**
 * The seeded Main-page layout. Values were read from the live rendered
 * DOM on the post-PR1 (12-column) grid so this config reproduces today's
 * appearance exactly — the sections-as-data refactor is a zero-visible-
 * change foundation. Later affordances (stretch, resize, cross-section
 * drag, section CRUD) mutate this shape; this is the default a fresh
 * browser (or a user who resets) starts from.
 *
 * Seeded spans (one full 12-col row unless noted):
 * - Live: account/usage stacked in cols 1–3, claude-status cols 4–9
 *   (rowSpan 2), live-sessions cols 10–12 (rowSpan 2). Explicit
 *   placement → `draggable:false`, `stretch:false`.
 * - Highlights: three quarter-width tiles (3+3+3 = 9/12 — the one
 *   under-filled row; stretch will later fill it to 4+4+4).
 * - Token Usage / System Pressure: a single full-width (12) card.
 * - Metrics: four quarter-width charts (3×4 = 12).
 * - Outcomes: two half-width charts (6+6 = 12).
 * - Tools & Activity: tool-latency (9) + agent-fanout (3, rowSpan 2) on
 *   row 1, project-breakdown (12) on row 2.
 */
export const DEFAULT_MAIN_SECTIONS: readonly MainSection[] = [
  {
    id: 'live',
    header: 'Live',
    hint: 'now',
    draggable: false,
    stretch: false,
    cards: [
      {
        id: 'account-switcher',
        colSpan: 3,
        rowSpan: 2,
        colStart: 1,
        rowStart: 1,
        minColSpan: 3,
      },
      {
        id: 'usage-history',
        colSpan: 3,
        rowSpan: 2,
        colStart: 1,
        rowStart: 3,
        minColSpan: 3,
      },
      {
        id: 'claude-status',
        colSpan: 6,
        rowSpan: 4,
        colStart: 4,
        rowStart: 1,
        minColSpan: 4,
      },
      {
        id: 'live-sessions',
        colSpan: 3,
        rowSpan: 4,
        colStart: 10,
        rowStart: 1,
        minColSpan: 3,
      },
    ],
  },
  {
    id: 'highlights',
    header: 'Highlights',
    hint: 'all time',
    draggable: true,
    stretch: true,
    cards: [
      { id: 'longest-session', colSpan: 3, rowSpan: 2, minColSpan: 3 },
      { id: 'highest-tokens', colSpan: 3, rowSpan: 2, minColSpan: 3 },
      { id: 'clean-run', colSpan: 3, rowSpan: 2, minColSpan: 3 },
    ],
  },
  {
    id: 'tokens',
    header: 'Token Usage',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [{ id: 'tokens-timeline', colSpan: 12, rowSpan: 4, minColSpan: 6 }],
  },
  {
    id: 'metrics',
    header: 'Metrics',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [
      { id: 'cache-efficiency', colSpan: 3, rowSpan: 2, minColSpan: 3 },
      { id: 'edit-acceptance', colSpan: 3, rowSpan: 2, minColSpan: 3 },
      { id: 'productivity', colSpan: 3, rowSpan: 2, minColSpan: 3 },
      { id: 'hook-activity', colSpan: 3, rowSpan: 2, minColSpan: 3 },
    ],
  },
  {
    id: 'outcomes',
    header: 'Outcomes',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [
      { id: 'session-outcomes', colSpan: 6, rowSpan: 2, minColSpan: 4 },
      { id: 'cost-by-outcome', colSpan: 6, rowSpan: 2, minColSpan: 4 },
    ],
  },
  {
    id: 'tools',
    header: 'Tools & Activity',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [
      { id: 'tool-latency', colSpan: 9, rowSpan: 2, minColSpan: 6 },
      { id: 'agent-fanout', colSpan: 3, rowSpan: 4, minColSpan: 3 },
      { id: 'project-breakdown', colSpan: 12, rowSpan: 2, minColSpan: 6 },
    ],
  },
  {
    id: 'pressure',
    header: 'System Pressure',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [{ id: 'system-pressure', colSpan: 12, rowSpan: 4, minColSpan: 6 }],
  },
]

/** Options for {@link moveCardBetweenSections}. */
export interface MoveCardBetweenSectionsOpts {
  /** The current full section list. */
  sections: readonly MainSection[]
  /** The card id being relocated. */
  cardId: string
  /** The section the card currently lives in. */
  fromSectionId: string
  /** The section the card is moving into. */
  toSectionId: string
  /** Insertion index within the target section's `cards` (clamped). */
  toIndex: number
}

/**
 * Moves a card from one section's `cards` array into another's at a given
 * index, preserving the card's full {@link MainCardConfig} (span, pin,
 * collapse, …). This is the state mutation behind the edit-mode
 * **"Move to section"** control: the card chrome emits a target section
 * id, the page calls this, and the card relocates. Section membership is
 * explicit, so the move is a plain array splice between two `cards[]`.
 *
 * The target is filtered for the moving id first, so a repeated call can't
 * duplicate the card. The caller is responsible for only offering
 * droppable sections as targets (Live is excluded — its cards are
 * CSS-grid hard-pinned); this helper does not consult `draggable`.
 *
 * @returns A new section list; the input is not mutated. A no-op (returns
 * a shallow copy) when the move can't be resolved — same source/target, or
 * the card isn't found in the source.
 */
export function moveCardBetweenSections(
  opts: MoveCardBetweenSectionsOpts,
): MainSection[] {
  const { sections, cardId, fromSectionId, toSectionId, toIndex } = opts
  if (fromSectionId === toSectionId) return [...sections]
  const sourceSection = sections.find((section) => section.id === fromSectionId)
  const movingCard = sourceSection?.cards.find((card) => card.id === cardId)
  if (movingCard === undefined) return [...sections]

  return sections.map((section) => {
    if (section.id === fromSectionId) {
      return {
        ...section,
        cards: section.cards.filter((card) => card.id !== cardId),
      }
    }
    if (section.id === toSectionId) {
      // Drop any existing copy first (defensive against a re-fire), then
      // splice the moving card in at the clamped target index.
      const withoutMoving = section.cards.filter((card) => card.id !== cardId)
      const clampedIndex = Math.max(0, Math.min(toIndex, withoutMoving.length))
      const nextCards = [
        ...withoutMoving.slice(0, clampedIndex),
        movingCard,
        ...withoutMoving.slice(clampedIndex),
      ]
      return { ...section, cards: nextCards }
    }
    return section
  })
}

/**
 * Id of the reserved **Unplaced** holding section. Deleting a non-empty
 * section parks its cards here instead of dropping them, preserving the
 * invariant "every pool id lives in exactly one section's cards[]". It is
 * rendered only in edit mode and only while it holds cards; it is never a
 * reorder/rename/delete target and is never offered as a move target (a
 * card leaves Unplaced by being moved back into a real section).
 */
export const UNPLACED_SECTION_ID = 'unplaced'

/** Default header for a section created via {@link addSection}. */
const NEW_SECTION_HEADER = 'New section'

/** Options for {@link reorderSection}. */
export interface ReorderSectionOpts {
  /** The current full section list. */
  sections: readonly MainSection[]
  /** The section to move. */
  sectionId: string
  /** Direction to move it one step. */
  direction: 'up' | 'down'
}

/**
 * Moves a section one step up or down in the ordered list (the edit-mode
 * ▲/▼ controls). The Unplaced holding section is pinned last: it never
 * moves, and a real section can't be pushed below it. A no-op at the
 * boundary (already first/last real section) or for an unknown id.
 *
 * @returns A new section list; the input is not mutated.
 */
export function reorderSection(opts: ReorderSectionOpts): MainSection[] {
  const { sections, sectionId, direction } = opts
  if (sectionId === UNPLACED_SECTION_ID) return [...sections]
  const fromIndex = sections.findIndex((section) => section.id === sectionId)
  if (fromIndex === -1) return [...sections]
  const toIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1
  if (toIndex < 0 || toIndex >= sections.length) return [...sections]
  // Never swap a real section past Unplaced — it stays the last entry.
  if (sections[toIndex]?.id === UNPLACED_SECTION_ID) return [...sections]
  const next = [...sections]
  const moving = next[fromIndex]
  const displaced = next[toIndex]
  if (moving === undefined || displaced === undefined) return [...sections]
  next[fromIndex] = displaced
  next[toIndex] = moving
  return next
}

/**
 * Appends a new empty section (draggable, stretching, no cards) so the
 * user can populate it via the per-card "Move to section" control. The new
 * section is inserted just before the Unplaced holding section when one
 * exists, so Unplaced stays last; otherwise it is appended at the end.
 *
 * The id is derived deterministically from existing `section-N` ids
 * (max + 1) rather than a random/time value, so the result is stable and
 * testable and never collides with a live id.
 *
 * @returns A new section list; the input is not mutated.
 */
export function addSection(sections: readonly MainSection[]): MainSection[] {
  // Highest existing `section-N` suffix, so a freshly added section never
  // reuses an id even after deletes.
  let highestSuffix = 0
  for (const section of sections) {
    const match = /^section-(\d+)$/.exec(section.id)
    if (match !== null) {
      const suffix = Number.parseInt(match[1] ?? '0', 10)
      if (suffix > highestSuffix) highestSuffix = suffix
    }
  }
  const newSection: MainSection = {
    id: `section-${highestSuffix + 1}`,
    header: NEW_SECTION_HEADER,
    draggable: true,
    stretch: true,
    cards: [],
  }
  const unplacedIndex = sections.findIndex(
    (section) => section.id === UNPLACED_SECTION_ID,
  )
  if (unplacedIndex === -1) return [...sections, newSection]
  return [
    ...sections.slice(0, unplacedIndex),
    newSection,
    ...sections.slice(unplacedIndex),
  ]
}

/** Options for {@link renameSection}. */
export interface RenameSectionOpts {
  /** The current full section list. */
  sections: readonly MainSection[]
  /** The section to rename. */
  sectionId: string
  /** The new header text. */
  header: string
}

/**
 * Sets a section's header (the edit-mode inline rename). A no-op for an
 * unknown id; other sections pass through unchanged.
 *
 * @returns A new section list; the input is not mutated.
 */
export function renameSection(opts: RenameSectionOpts): MainSection[] {
  const { sections, sectionId, header } = opts
  return sections.map((section) =>
    section.id === sectionId ? { ...section, header } : section,
  )
}

/** Options for {@link deleteSection}. */
export interface DeleteSectionOpts {
  /** The current full section list. */
  sections: readonly MainSection[]
  /** The section to delete. */
  sectionId: string
}

/**
 * Deletes a section and parks its cards in the reserved Unplaced holding
 * section so no pool id is lost (the {@link UNPLACED_SECTION_ID}
 * invariant). If Unplaced already exists its cards are appended; otherwise
 * it is created at the end of the list. Deleting an empty section simply
 * removes it (no Unplaced created). Deleting Unplaced itself is a no-op.
 *
 * @returns A new section list; the input is not mutated.
 */
export function deleteSection(opts: DeleteSectionOpts): MainSection[] {
  const { sections, sectionId } = opts
  if (sectionId === UNPLACED_SECTION_ID) return [...sections]
  const target = sections.find((section) => section.id === sectionId)
  if (target === undefined) return [...sections]

  const remaining = sections.filter((section) => section.id !== sectionId)
  // Nothing to rehome → plain removal.
  if (target.cards.length === 0) return remaining

  const existingUnplacedIndex = remaining.findIndex(
    (section) => section.id === UNPLACED_SECTION_ID,
  )
  if (existingUnplacedIndex === -1) {
    const unplacedSection: MainSection = {
      id: UNPLACED_SECTION_ID,
      header: 'Unplaced',
      draggable: true,
      stretch: true,
      cards: [...target.cards],
    }
    return [...remaining, unplacedSection]
  }
  return remaining.map((section) =>
    section.id === UNPLACED_SECTION_ID
      ? { ...section, cards: [...section.cards, ...target.cards] }
      : section,
  )
}

/**
 * True when `cardKey` is present on the Main page AND currently visible —
 * i.e. it lives in some section's `cards` and is not flagged `hidden`. This
 * is the "present" signal the add-card picker's checkbox reads on the Main
 * page (checked = visible).
 *
 * Note the Main page does NOT support true removal (splicing a card out of
 * the store): {@link mergeSectionsWithDefaults} would back-fill any default
 * card absent from the store on the next reload, resurrecting it. So the
 * picker curates via the `hidden` flag instead (see
 * {@link setCardHiddenInSections}), and a removed card reads here as
 * not-visible while staying in the store.
 */
export function isCardVisibleInSections(
  sections: readonly MainSection[],
  cardKey: string,
): boolean {
  for (const section of sections) {
    for (const card of section.cards) {
      if (card.id === cardKey) return card.hidden !== true
    }
  }
  return false
}

/** Options for {@link setCardHiddenInSections}. */
export interface SetCardHiddenInSectionsOpts {
  /** The current full section list. */
  sections: readonly MainSection[]
  /** The card id to hide or restore. */
  cardKey: string
  /** `true` hides the card (removes it from render); `false` restores it. */
  hidden: boolean
}

/**
 * Sets the `hidden` flag on whichever section holds `cardKey`, leaving the
 * card in place. This is how the add-card picker "removes" (hide) and
 * "adds back" (restore) a card on the Main page without splicing it out of
 * the store — see {@link isCardVisibleInSections} for why true removal is
 * unsafe here.
 *
 * A hidden card stays in its section's `cards` (so its slot, span, and pin
 * are remembered) but {@link deriveManifest} forwards `hidden:true` and the
 * grid omits it from render — identical to the per-card hide button and the
 * HiddenCardsPill restore, just driven from the picker.
 *
 * A no-op (returns a shallow copy) when no section holds the card.
 *
 * @returns A new section list; the input is not mutated.
 */
export function setCardHiddenInSections(
  opts: SetCardHiddenInSectionsOpts,
): MainSection[] {
  const { sections, cardKey, hidden } = opts
  return sections.map((section) => {
    if (!section.cards.some((card) => card.id === cardKey)) return section
    return {
      ...section,
      cards: section.cards.map((card) =>
        card.id === cardKey ? { ...card, hidden } : card,
      ),
    }
  })
}

/**
 * Resolves the hint string a section's {@link SectionLabel} should show.
 * Range-driven sections render the live range token (never a stored
 * value); static sections render their literal hint.
 */
export function resolveSectionHint(
  section: MainSection,
  range: StandardRange,
): string | undefined {
  if (section.hintFromRange === true) return range
  return section.hint
}

/**
 * Projects a section's card configs into the {@link MagpieCardManifestEntry}
 * array a {@link MagpieCardGrid} consumes. Every grid-relevant field is
 * forwarded, including `minColSpan` (the grid clamps resize to this floor) and
 * `pinned` (the grid skips pinned cards during proportional stretch) — both are
 * grid-visible now, not page-only. The card's `colSpan` becomes the manifest's
 * `colSpan`, which the grid injects as a `defaultColSpan` override so the
 * seeded span renders without the card component having to declare it.
 */
export function deriveManifest(
  section: MainSection,
): MagpieCardManifestEntry[] {
  return section.cards.map((card) => {
    const entry: MagpieCardManifestEntry = {
      id: card.id,
      colSpan: card.colSpan,
    }
    if (card.rowSpan !== undefined) entry.rowSpan = card.rowSpan
    if (card.colStart !== undefined) entry.colStart = card.colStart
    if (card.rowStart !== undefined) entry.rowStart = card.rowStart
    if (card.collapsed !== undefined) entry.collapsed = card.collapsed
    if (card.hidden !== undefined) entry.hidden = card.hidden
    // minColSpan/minRowSpan and pinned are now grid-visible: the grid needs
    // the floors to clamp resize and the pin to skip a card during stretch.
    if (card.minColSpan !== undefined) entry.minColSpan = card.minColSpan
    if (card.minRowSpan !== undefined) entry.minRowSpan = card.minRowSpan
    if (card.pinned !== undefined) entry.pinned = card.pinned
    return entry
  })
}

/**
 * Folds a grid's `onManifestChange` emission back into the page's section list.
 * The grid emits on reorder, collapse/hide toggles, AND resize (which writes
 * `colSpan` + `pinned: true`), so every field round-trips through here: this
 * re-derives the target section's `cards` in the manifest's new order, taking
 * each field from the manifest entry when present and falling back to the
 * stored config otherwise. Other sections pass through unchanged.
 *
 * @param sections - The current full section list.
 * @param sectionId - Which section the grid emitted a change for.
 * @param nextManifest - The grid's new manifest (reordered / toggled / resized).
 */
export function applyManifestToSection(
  sections: readonly MainSection[],
  sectionId: string,
  nextManifest: readonly MagpieCardManifestEntry[],
): MainSection[] {
  return sections.map((section) => {
    if (section.id !== sectionId) return section
    // Index the existing configs so we can carry forward the page-only
    // fields (minColSpan, pinned) that aren't part of the manifest.
    const configById = new Map<string, MainCardConfig>(
      section.cards.map((card) => [card.id, card]),
    )
    const nextCards: MainCardConfig[] = nextManifest.map((manifestEntry) => {
      const existing = configById.get(manifestEntry.id)
      // `??` (not `||`) so a manifest entry that explicitly sets
      // collapsed/hidden to `false` (a restore) is honoured rather than
      // falling back to the stored value.
      const nextCard: MainCardConfig = {
        id: manifestEntry.id,
        colSpan:
          manifestEntry.colSpan ??
          existing?.colSpan ??
          MAIN_CARD_FALLBACK_COLSPAN,
        rowSpan: manifestEntry.rowSpan ?? existing?.rowSpan,
        colStart: manifestEntry.colStart ?? existing?.colStart,
        rowStart: manifestEntry.rowStart ?? existing?.rowStart,
        // minColSpan/minRowSpan + pinned now round-trip through the manifest
        // (the resize actions set them on the grid side), so take the entry's
        // value when present, falling back to the stored config.
        minColSpan: manifestEntry.minColSpan ?? existing?.minColSpan,
        minRowSpan: manifestEntry.minRowSpan ?? existing?.minRowSpan,
        pinned: manifestEntry.pinned ?? existing?.pinned,
        collapsed: manifestEntry.collapsed ?? existing?.collapsed,
        hidden: manifestEntry.hidden ?? existing?.hidden,
      }
      return nextCard
    })
    return { ...section, cards: nextCards }
  })
}
