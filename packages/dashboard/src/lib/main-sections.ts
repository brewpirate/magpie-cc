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
        rowSpan: 1,
        colStart: 1,
        rowStart: 1,
        minColSpan: 3,
      },
      {
        id: 'usage-history',
        colSpan: 3,
        rowSpan: 1,
        colStart: 1,
        rowStart: 2,
        minColSpan: 3,
      },
      {
        id: 'claude-status',
        colSpan: 6,
        rowSpan: 2,
        colStart: 4,
        rowStart: 1,
        minColSpan: 4,
      },
      {
        id: 'live-sessions',
        colSpan: 3,
        rowSpan: 2,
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
      { id: 'longest-session', colSpan: 3, rowSpan: 1, minColSpan: 3 },
      { id: 'highest-tokens', colSpan: 3, rowSpan: 1, minColSpan: 3 },
      { id: 'clean-run', colSpan: 3, rowSpan: 1, minColSpan: 3 },
    ],
  },
  {
    id: 'tokens',
    header: 'Token Usage',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [{ id: 'tokens-timeline', colSpan: 12, rowSpan: 2, minColSpan: 6 }],
  },
  {
    id: 'metrics',
    header: 'Metrics',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [
      { id: 'cache-efficiency', colSpan: 3, rowSpan: 1, minColSpan: 3 },
      { id: 'edit-acceptance', colSpan: 3, rowSpan: 1, minColSpan: 3 },
      { id: 'productivity', colSpan: 3, rowSpan: 1, minColSpan: 3 },
      { id: 'hook-activity', colSpan: 3, rowSpan: 1, minColSpan: 3 },
    ],
  },
  {
    id: 'outcomes',
    header: 'Outcomes',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [
      { id: 'session-outcomes', colSpan: 6, rowSpan: 1, minColSpan: 4 },
      { id: 'cost-by-outcome', colSpan: 6, rowSpan: 1, minColSpan: 4 },
    ],
  },
  {
    id: 'tools',
    header: 'Tools & Activity',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [
      { id: 'tool-latency', colSpan: 9, rowSpan: 1, minColSpan: 6 },
      { id: 'agent-fanout', colSpan: 3, rowSpan: 2, minColSpan: 3 },
      { id: 'project-breakdown', colSpan: 12, rowSpan: 1, minColSpan: 6 },
    ],
  },
  {
    id: 'pressure',
    header: 'System Pressure',
    hintFromRange: true,
    draggable: true,
    stretch: true,
    cards: [{ id: 'system-pressure', colSpan: 12, rowSpan: 2, minColSpan: 6 }],
  },
]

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
 * array a {@link MagpieCardGrid} consumes. Only the grid-known fields are
 * forwarded — `minColSpan` and `pinned` stay on the page side because the
 * grid doesn't (yet) act on them. The card's `colSpan` becomes the
 * manifest's `colSpan`, which the grid injects as a `defaultColSpan`
 * override so the seeded span renders without the card component having
 * to declare it.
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
    // minColSpan and pinned are now grid-visible: the grid needs the
    // floor to clamp resize and the pin to skip a card during stretch.
    if (card.minColSpan !== undefined) entry.minColSpan = card.minColSpan
    if (card.pinned !== undefined) entry.pinned = card.pinned
    return entry
  })
}

/**
 * Folds a grid's `onManifestChange` emission back into the page's
 * section list. The grid only ever reorders entries or toggles
 * collapsed/hidden, so this re-derives the target section's `cards` in
 * the manifest's new order while **preserving** the page-only fields
 * (`minColSpan`, `pinned`) the grid never sees. Other sections pass
 * through unchanged.
 *
 * @param sections - The current full section list.
 * @param sectionId - Which section the grid emitted a change for.
 * @param nextManifest - The grid's new manifest (reordered / toggled).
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
        // minColSpan + pinned now round-trip through the manifest (the
        // resize action sets them on the grid side), so take the entry's
        // value when present, falling back to the stored config.
        minColSpan: manifestEntry.minColSpan ?? existing?.minColSpan,
        pinned: manifestEntry.pinned ?? existing?.pinned,
        collapsed: manifestEntry.collapsed ?? existing?.collapsed,
        hidden: manifestEntry.hidden ?? existing?.hidden,
      }
      return nextCard
    })
    return { ...section, cards: nextCards }
  })
}
