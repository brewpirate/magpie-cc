import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Eye } from 'lucide-react'
import type React from 'react'
import { Children, cloneElement, isValidElement, useState } from 'react'
import { mergeClassNames } from '@/components/ui/utils'
import type {
  MagpieCardColSpan,
  MagpieCardDragHandleProps,
  MagpieCardGridForwardedProps,
  MagpieCardMoveTarget,
  MagpieCardProps,
  MagpieCardSpan,
} from './MagpieCard'

/**
 * Pixel size for the {@link HiddenCardsPill}'s eye icon. Named per
 * `naming-and-style.md`'s no-magic-numbers rule. Smaller than the
 * card chrome icons because the pill itself sits at small mono-text
 * scale; sized to align baselines with the surrounding 11-12px
 * font-size.
 */
const HIDDEN_PILL_ICON_SIZE_PX = 12

/**
 * PointerSensor activation distance for the drag handle. The user
 * must move the pointer more than this many pixels while holding
 * the handle before a drag actually starts — below the threshold,
 * the press registers as a click instead. Tuned to 4px because:
 * 3px is hair-trigger (accidental drags from imprecise clicks) and
 * 8px feels sluggish (the card visibly fails to follow the cursor
 * for the first frames of motion). 4px is the smallest value that
 * doesn't trip on click jitter on a typical desktop mouse.
 */
const DRAG_POINTER_ACTIVATION_DISTANCE_PX = 4

/**
 * The grid's column count at `md+` (the `md:grid-cols-12` track). The
 * resize action clamps a card's `colSpan` to this ceiling so a card can
 * never declare more columns than the grid has. Named per the
 * no-magic-numbers rule; if the grid ever re-widens, this and the
 * `COL_SPAN_CLASS` table move together.
 */
const MAGPIE_GRID_COLUMN_COUNT = 12

/**
 * Absolute floor for a card's `colSpan` when its manifest entry declares
 * no `minColSpan`. One column is the smallest a card can be without
 * vanishing; per-card floors (stat tiles 3, charts 4, tables 6) override
 * this upward via the manifest's `minColSpan`.
 */
const MAGPIE_DEFAULT_MIN_COLSPAN = 1

/**
 * The column span a card renders at when neither its manifest entry nor
 * its props declare one — mirrors {@link MagpieCard}'s `defaultColSpan`
 * fallback (a quarter of the 12-col grid). Used only by the resize
 * handler's defensive fallback; every Main-page card config declares an
 * explicit `colSpan`, so this rarely fires. Kept in sync with the card's
 * default by the comment on both sides.
 */
const IMPLICIT_DEFAULT_COLSPAN: MagpieCardColSpan = 3

/**
 * Clamps an arbitrary integer into the valid {@link MagpieCardColSpan}
 * range `[1, 12]`. The cast is sound because the result is bounded to
 * that range; the lookup tables in {@link MagpieCard} have an entry for
 * every value 1–12.
 */
function clampColSpan(value: number): MagpieCardColSpan {
  return Math.min(
    MAGPIE_GRID_COLUMN_COUNT,
    Math.max(MAGPIE_DEFAULT_MIN_COLSPAN, value),
  ) as MagpieCardColSpan
}

/**
 * The grid's maximum row span — the ceiling the height-resize `+` control stops
 * at. Rows are a fixed 120px baseline (see {@link MagpieCard}'s height tables),
 * and a card never declares more than eight 120px row-tracks of height (≈ the
 * old four 240px rows), so this caps at 8. Named per the no-magic-numbers rule;
 * mirrors {@link MagpieCard}'s `MAGPIE_GRID_MAX_ROWSPAN` and the row lookup
 * tables, which move together if the row axis ever grows.
 */
const MAGPIE_GRID_MAX_ROWSPAN = 8

/**
 * Absolute floor for a card's `rowSpan` when its manifest entry declares no
 * `minRowSpan`. One row is the smallest a card can be; per-card floors (a chart
 * that needs two rows to read) override this upward via the manifest's
 * `minRowSpan`. Mirrors {@link MAGPIE_DEFAULT_MIN_COLSPAN} on the column axis.
 */
const MAGPIE_DEFAULT_MIN_ROWSPAN = 1

/**
 * The row span a card renders at when neither its manifest entry nor its props
 * declare one — mirrors {@link MagpieCard}'s `defaultRowSpan` fallback (2 on
 * the 120px half-row grid = 240px, the old "1 row tall" default). Used only by
 * the height-resize handler's defensive fallback; most card configs declare an
 * explicit `rowSpan`, so this rarely fires.
 */
const IMPLICIT_DEFAULT_ROWSPAN: MagpieCardSpan = 2

/**
 * Computes each card's **stretched** column span so every row fills the
 * full grid width. The seeded `colSpan` is a proportional **weight**, not
 * a fixed width: within a row, **pinned** cards (the resize action sets
 * `pinned`) hold their exact `colSpan`, and the remaining columns are
 * split among the **unpinned** cards in proportion to their weight.
 *
 * This is what makes a section like Highlights — three quarter-width
 * tiles summing to 9/12 — fill the row (4+4+4) instead of leaving a gap,
 * while a row that already sums to 12 is returned unchanged.
 *
 * Rows are partitioned by a greedy walk that sums raw `colSpan` until the
 * next card would overflow 12. **Caveat — rowSpan is not modelled here:**
 * a `rowSpan > 1` card occupies its column band across two grid rows, but
 * this 1-D partition treats it as a single row's worth of width. That is
 * safe for the current layout because the only under-filled row
 * (Highlights) has no tall cards, and every section that *does* have a
 * `rowSpan-2` card already sums to exactly 12 per row (so stretch is a
 * no-op there). If a future layout puts a resizable, under-filled row
 * next to a tall card, upgrade this to a 2-D pack.
 *
 * @param entries - Visible cards in render order (hidden already filtered).
 * @param fallbackColSpan - Span assumed for an entry that declares none.
 * @returns A map from card id to its stretched {@link MagpieCardColSpan}.
 */
export function computeStretchedColSpans(
  entries: readonly MagpieCardManifestEntry[],
  fallbackColSpan: MagpieCardColSpan,
): Map<string, MagpieCardColSpan> {
  const result = new Map<string, MagpieCardColSpan>()

  type RowCard = { id: string; colSpan: number; pinned: boolean }
  let currentRow: RowCard[] = []
  let currentRowSum = 0

  // Distributes one completed row's columns: pinned cards keep their
  // width, unpinned cards share the remainder by weight, and any rounding
  // drift is absorbed by the heaviest unpinned card so the row sums
  // exactly to the grid width.
  const flushRow = (): void => {
    if (currentRow.length === 0) return
    const pinnedCards = currentRow.filter((rowCard) => rowCard.pinned)
    const unpinnedCards = currentRow.filter((rowCard) => !rowCard.pinned)
    // Pinned cards always hold their declared span.
    for (const pinnedCard of pinnedCards) {
      result.set(pinnedCard.id, clampColSpan(pinnedCard.colSpan))
    }
    const pinnedSum = pinnedCards.reduce(
      (sum, rowCard) => sum + rowCard.colSpan,
      0,
    )
    const remainder = MAGPIE_GRID_COLUMN_COUNT - pinnedSum
    const weightSum = unpinnedCards.reduce(
      (sum, rowCard) => sum + rowCard.colSpan,
      0,
    )
    // Nothing to stretch (no unpinned cards, zero weight, or no room left)
    // → unpinned cards keep their raw width.
    if (unpinnedCards.length === 0 || weightSum <= 0 || remainder <= 0) {
      for (const unpinnedCard of unpinnedCards) {
        result.set(unpinnedCard.id, clampColSpan(unpinnedCard.colSpan))
      }
      currentRow = []
      currentRowSum = 0
      return
    }
    const stretched = unpinnedCards.map((rowCard) => ({
      id: rowCard.id,
      weight: rowCard.colSpan,
      span: Math.max(
        MAGPIE_DEFAULT_MIN_COLSPAN,
        Math.round((rowCard.colSpan * remainder) / weightSum),
      ),
    }))
    const stretchedSum = stretched.reduce(
      (sum, stretchedCard) => sum + stretchedCard.span,
      0,
    )
    // Push rounding drift onto the heaviest card so the row totals exactly
    // `remainder` (added to the pinned sum, the row hits the grid width).
    const drift = remainder - stretchedSum
    if (drift !== 0) {
      const heaviest = stretched.reduce((winner, candidate) =>
        candidate.weight > winner.weight ? candidate : winner,
      )
      heaviest.span = Math.max(
        MAGPIE_DEFAULT_MIN_COLSPAN,
        heaviest.span + drift,
      )
    }
    for (const stretchedCard of stretched) {
      result.set(stretchedCard.id, clampColSpan(stretchedCard.span))
    }
    currentRow = []
    currentRowSum = 0
  }

  for (const manifestEntry of entries) {
    const colSpan = manifestEntry.colSpan ?? fallbackColSpan
    // Start a new row when this card would overflow the grid width (but
    // never leave a row empty — a single >12 card can't happen since
    // colSpan maxes at 12).
    if (
      currentRowSum + colSpan > MAGPIE_GRID_COLUMN_COUNT &&
      currentRow.length > 0
    ) {
      flushRow()
    }
    currentRow.push({
      id: manifestEntry.id,
      colSpan,
      pinned: manifestEntry.pinned === true,
    })
    currentRowSum += colSpan
  }
  flushRow()

  return result
}

/**
 * One entry in a {@link MagpieCardGrid}'s manifest. The `id` matches a
 * child {@link MagpieCard}'s `id`; the optional fields override the
 * card's declared defaults. Entries for unknown ids are silently
 * ignored — manifests can outlast cards, and adding a card to the
 * JSX without updating the manifest should not throw.
 *
 * The **order** of entries in a manifest array is load-bearing:
 * {@link MagpieCardGrid} renders cards in manifest order (cards
 * without an entry append in JSX order behind those that do have
 * entries). Drag-to-rearrange writes the new order back via the
 * `onManifestChange` callback.
 */
export interface MagpieCardManifestEntry {
  /** Matches the {@link MagpieCard.id} prop. */
  id: string
  /** Overrides {@link MagpieCardProps.defaultColSpan}. */
  colSpan?: MagpieCardColSpan
  /** Overrides {@link MagpieCardProps.defaultRowSpan}. */
  rowSpan?: MagpieCardSpan
  /** Overrides {@link MagpieCardProps.defaultColStart}. */
  colStart?: MagpieCardColSpan
  /** Overrides {@link MagpieCardProps.defaultRowStart}. */
  rowStart?: MagpieCardSpan
  /** When true, the grid omits the card entirely from the rendered
   *  output. The card's hooks still run if they were called outside
   *  the JSX tree; the grid's job is presentation, not lifecycle. */
  hidden?: boolean
  /** When true, the card is removed from the page for good: the grid
   *  drops it from render (like {@link MagpieCardManifestEntry.hidden}) but,
   *  unlike hidden, it is NOT counted by the "N cards hidden" restore pill —
   *  so a removed card leaves no in-page trace. The entry itself stays in the
   *  stored manifest as a tombstone, which is what stops `useManifestState`'s
   *  merge-with-defaults from resurrecting a removed default card on reload.
   *  (Re-adding is a future "manage cards" picker; until then removal is
   *  one-way.) */
  removed?: boolean
  /** When true, the card's body is not rendered — only its header
   *  stays — AND the card wrapper drops its `min-height: 120px`
   *  baseline. A row containing only collapsed cards shrinks to
   *  header height; a row mixing expanded and collapsed cards
   *  keeps the row tall (driven by the expanded card's
   *  min-height) but the collapsed card aligns to the top of its
   *  cell via `align-self: start` so its border ends at the
   *  header. The grid track is shared, not selectively shrinkable
   *  per cell — CSS Grid can't do that. */
  collapsed?: boolean
  /** Resize floor — the in-edit-mode `-` button can't shrink the card
   *  below this many columns. Forwarded to the card so it can disable
   *  the `-` control at the floor. Defaults to 1 when absent. */
  minColSpan?: MagpieCardColSpan
  /** Height-resize floor — the in-edit-mode height `-` control can't shrink
   *  the card below this many rows. Forwarded to the card so it can disable
   *  the control at the floor. Defaults to 1 when absent. Mirrors
   *  {@link MagpieCardManifestEntry.minColSpan} on the row axis. */
  minRowSpan?: MagpieCardSpan
  /** Set by the resize action. A pinned card holds its exact `colSpan`
   *  during proportional row-stretch; unpinned cards share the row
   *  remainder by weight. This is the explicit lock signal — seeding a
   *  `colSpan` alone does NOT lock a card. */
  pinned?: boolean
}

/**
 * Props for {@link MagpieCardGrid}. The grid scans its children for
 * elements with a string `props.id` — that includes direct
 * `<MagpieCard>` usage AND wrapper components whose render returns a
 * MagpieCard (e.g.
 * `<CacheEfficiencyCard id="cache-efficiency" range="7d" />`).
 * Identification by `props.id` (not `child.type === MagpieCard`) is what
 * lets wrapper components live in a grid;
 * wrappers must accept `id` as a required prop AND forward the
 * `MagpieCardGridForwardedProps` bag onto their internal MagpieCard.
 *
 * The grid is **controlled** when `onManifestChange` is supplied —
 * the parent owns manifest state and the grid emits the new value
 * after each collapse/hide/restore/reorder. Without
 * `onManifestChange` the card chrome controls (drag handle +
 * chevron + hide button) are NOT rendered, because there's no one
 * to receive their mutations; the grid stays a pure presentational
 * layout.
 */
export interface MagpieCardGridProps {
  /**
   * Optional layout overrides keyed by card id. Card-declared
   * `defaultColSpan` / `defaultRowSpan` win when no entry exists for
   * a given id; with an entry, the entry's fields override.
   * Hidden cards are omitted from render; collapsed cards render
   * with body hidden. **Manifest entry order is the render order**:
   * cards in the manifest render in manifest order; cards without
   * an entry append after, in JSX order.
   */
  manifest?: readonly MagpieCardManifestEntry[]
  /**
   * Emitted whenever the user collapses/expands, hides/restores, or
   * drags-to-reorder a card. Receives the new manifest derived from
   * the current one; the parent persists it. Required for the
   * chrome controls (drag handle, chevron, hide button) to be
   * visible — without this callback the controls are omitted
   * because there's no consumer for the mutations.
   */
  onManifestChange?: (next: readonly MagpieCardManifestEntry[]) => void
  /**
   * Opt-out of drag-to-rearrange while keeping collapse + hide
   * chrome. Defaults to `true`. Sections with explicit grid
   * placement (`defaultColStart` / `defaultRowStart` on every card)
   * must set this to `false` because their cards are CSS-grid
   * hard-pinned and `arrayMove` on the manifest reorders entries
   * without touching the per-card pins — the visual effect is the
   * drag-kit animation followed by a snap-back on drop (false
   * affordance). When `draggable === false` the drag handle is
   * suppressed and the SortableContext is still mounted so
   * collapse/hide chrome works unchanged; no `arrayMove` happens
   * because no drag can start.
   */
  draggable?: boolean
  /**
   * When true, the grid is in layout-edit mode: every card keeps its
   * chrome cluster persistently visible (instead of hover-reveal) and
   * surfaces edit affordances. Threaded into each card via the
   * forwarded props. Defaults to `false` (read mode). Independent of
   * `draggable` — a non-draggable section (Live) still shows its
   * collapse/hide chrome persistently in edit mode.
   */
  isEditMode?: boolean
  /**
   * When true, each row's unpinned cards stretch to fill the full
   * 12-column width in proportion to their seeded `colSpan` weight
   * (pinned cards hold their exact width). Defaults to `false` so grids
   * that don't opt in — including the other routes that share this
   * component — render at their declared spans unchanged. Sections with
   * explicit `colStart`/`rowStart` placement (e.g. Live) must leave this
   * `false`: stretching would rewrite the hand-tuned geometry.
   */
  stretch?: boolean
  /**
   * Destinations offered by each card's edit-mode "Move to section" menu
   * (the same list for every card in this grid — the page computes "all
   * other relocatable sections"). Forwarded to each card's chrome. Omitted
   * for sections whose cards can't move out (Live), which suppresses the
   * move control entirely.
   */
  moveTargets?: readonly MagpieCardMoveTarget[]
  /**
   * Invoked when a card's move menu picks a destination. Receives the card
   * id and the chosen target id; the page performs the relocation. Wired
   * together with {@link MagpieCardGridProps.moveTargets}.
   */
  onMoveCard?: (cardId: string, targetId: string) => void
  /**
   * The cards to arrange. The grid's contract is **MagpieCard
   * children only** — non-MagpieCard children are silently dropped
   * so the manifest can address every child unambiguously by id.
   * Calling code that wants non-card markup adjacent to a grid
   * should put it outside the grid wrapper.
   */
  children: React.ReactNode
}

/**
 * Returns a new manifest with a single entry's field set to `value`.
 * Adds the entry when it doesn't already exist. Pure — does not
 * mutate the input. Used by the chevron and hide callbacks the grid
 * threads into each card.
 */
function setEntryField(
  manifest: readonly MagpieCardManifestEntry[],
  cardId: string,
  field: 'collapsed' | 'hidden' | 'removed',
  value: boolean,
): MagpieCardManifestEntry[] {
  let existing = false
  const next: MagpieCardManifestEntry[] = manifest.map((manifestEntry) => {
    if (manifestEntry.id !== cardId) return manifestEntry
    existing = true
    return { ...manifestEntry, [field]: value }
  })
  if (!existing) {
    next.push({ id: cardId, [field]: value })
  }
  return next
}

/**
 * Computes the **effective manifest** for rendering: every card that
 * the grid receives as a child gets a manifest entry, in the order
 * they will be rendered. Cards already in the manifest keep their
 * declared position; cards without a manifest entry append in JSX
 * order behind them.
 *
 * This shape is what feeds the sortable layer — `@dnd-kit/sortable`
 * needs every draggable card to have an id in the `items` array, so
 * any card without a manifest entry must be materialized as a
 * synthetic entry. When the user drags such a card, the drag-end
 * handler writes the full effective manifest back, persisting the
 * synthesis.
 */
function buildEffectiveManifest(
  manifest: readonly MagpieCardManifestEntry[],
  childCardIds: readonly string[],
): MagpieCardManifestEntry[] {
  const manifestIds = new Set(manifest.map((manifestEntry) => manifestEntry.id))
  const synthetic: MagpieCardManifestEntry[] = childCardIds
    .filter((cardId) => !manifestIds.has(cardId))
    .map((cardId) => ({ id: cardId }))
  // Manifest entries first (in their declared order), then synthetic
  // entries for unmentioned cards. Hidden entries stay in the
  // effective manifest — the grid filters them out at render time,
  // not here, so the manifest stored to localStorage remembers
  // hidden cards' positions.
  return [...manifest, ...synthetic]
}

/**
 * Sortable wrapper around a single {@link MagpieCard}. Calls
 * `useSortable(id)` (which requires being inside a
 * {@link SortableContext}) and clones the card with the
 * ref/style/handle-props the dnd-kit layer needs. This component
 * exists because hooks can't be called inside the
 * {@link Children.map} callback in the grid below — each draggable
 * item must be its own component instance so it can host its own
 * hook.
 *
 * Props: the original `card` element (whose `id` is the sortable
 * id) and any pre-computed overrides the grid wants to merge in
 * (span overrides, collapsed flag, chrome callbacks). The wrapper
 * merges those with the sortable bag before calling `cloneElement`
 * exactly once.
 */
function SortableMagpieCard({
  card,
  cardId,
  overrides,
  draggable,
}: {
  card: React.ReactElement
  cardId: string
  overrides: Partial<MagpieCardProps>
  /**
   * When false, the drag handle is suppressed (no `dragHandleProps`
   * injected so the MagpieCard's handle button doesn't render) but
   * the SortableContext is still active for the OTHER cards in the
   * grid that might be draggable. Used for sections with explicit
   * grid placement where drag would be a false affordance.
   */
  draggable: boolean
}): React.ReactElement {
  const sortable = useSortable({ id: cardId })
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = sortable
  // dnd-kit's listeners type is the internal `SyntheticListenerMap`
  // which isn't part of its public type surface; cast through
  // unknown to the loose `Record<string, fn>` shape MagpieCard's
  // public prop expects. The runtime contract (event-name keys
  // bound to handlers) is identical.
  const dragHandleProps: MagpieCardDragHandleProps | undefined = draggable
    ? {
        attributes,
        listeners: listeners as unknown as
          | Record<string, (event: unknown) => void>
          | undefined,
      }
    : undefined
  const wrapperStyle: React.CSSProperties = {
    // `CSS.Transform.toString` formats the dnd-kit Transform tuple as
    // a CSS `translate3d(...) scale(...)` string. Returns `undefined`
    // when no transform is active — that's fine; React skips the
    // style attribute in that case.
    transform: CSS.Transform.toString(transform),
    transition,
  }
  // Cast through `MagpieCardGridForwardedProps`: the wrapper element
  // is typed as `React.ReactElement` (unknown props) because it can
  // be either a direct `<MagpieCard>` or a wrapper component, and
  // cloneElement's inference can't bridge that gap. The contract is
  // that any card in a MagpieCardGrid accepts this bag and forwards
  // it onto its internal MagpieCard.
  const sortableProps: MagpieCardGridForwardedProps = {
    ...overrides,
    setNodeRef,
    wrapperStyle,
    dragHandleProps,
    isDragging,
  }
  return cloneElement(card, sortableProps as Partial<MagpieCardProps>)
}

/**
 * Renders the "N cards hidden · Show" pill below the grid when any
 * manifest entry has `hidden: true`. Clicking expands an inline list
 * with a Restore button per hidden card — the lightweight in-page
 * restore affordance the layout uses instead of a separate settings
 * page (keeps hiding reversible without context-switching).
 */
function HiddenCardsPill({
  hiddenIds,
  manifest,
  onManifestChange,
}: {
  hiddenIds: readonly string[]
  manifest: readonly MagpieCardManifestEntry[]
  onManifestChange: (next: readonly MagpieCardManifestEntry[]) => void
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="mt-4 rounded-lg border border-border bg-card/60">
      <button
        type="button"
        onClick={(): void => setExpanded((previous) => !previous)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 font-mono text-muted-foreground text-xs hover:text-foreground"
        aria-expanded={expanded}
      >
        <span className="flex items-center gap-2">
          <Eye size={HIDDEN_PILL_ICON_SIZE_PX} />
          {hiddenIds.length} card{hiddenIds.length === 1 ? '' : 's'} hidden
        </span>
        <span>{expanded ? 'Hide list' : 'Show'}</span>
      </button>
      {expanded && (
        <ul className="border-border border-t px-3 py-2">
          {hiddenIds.map((hiddenCardId) => (
            <li
              key={hiddenCardId}
              className="flex items-center justify-between gap-3 py-1 font-mono text-foreground text-xs"
            >
              <span className="truncate">{hiddenCardId}</span>
              <button
                type="button"
                onClick={(): void =>
                  onManifestChange(
                    setEntryField(manifest, hiddenCardId, 'hidden', false),
                  )
                }
                className="shrink-0 rounded border border-border px-2 py-0.5 hover:bg-muted"
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Grid container that arranges {@link MagpieCard}s into a 12-column
 * CSS grid at `md+` breakpoints and a single column at narrower
 * widths. Per-card spans come from either the card's declared
 * defaults or an optional manifest override.
 *
 * Row tracks size by content (`grid-auto-rows: auto`); each expanded
 * card carries a per-rowSpan `min-height` (120px × rowSpan + gaps)
 * to enforce the "1 row tall" baseline. Collapsed cards drop the
 * min-height — a row containing only collapsed cards shrinks to
 * header height. Strict order, NOT `grid-auto-flow: dense`: anchor
 * links (`#card-foo`) are stable identifiers per card, and dense
 * flow would move cards between visits if a neighbour got hidden.
 *
 * **Manifest precedence**: card-declared defaults are the source of
 * truth when no manifest is provided; with a manifest, each entry's
 * fields fully override the card's defaults (mix-and-match —
 * `colSpan` from manifest, `rowSpan` from card — is supported by
 * leaving the override undefined).
 *
 * **Controlled chrome** — when `onManifestChange` is supplied, the
 * grid wraps its children in a `DndContext` + `SortableContext` and
 * threads collapse/hide/drag callbacks into each card so the
 * chevron, hide button, and drag handle render and mutate the
 * manifest via the supplied callback. When `onManifestChange` is
 * omitted the grid stays a pure presentational layout (no chrome
 * controls, no mutations, no drag).
 *
 * **Render order** — when a manifest is present, cards render in
 * manifest order (cards without an entry append in JSX order
 * behind those with entries). When no manifest is supplied, JSX
 * order wins.
 *
 * See `/dev/magpie-grid` for the working demo.
 */
export function MagpieCardGrid({
  manifest,
  onManifestChange,
  draggable = true,
  isEditMode = false,
  stretch = false,
  moveTargets,
  onMoveCard,
  children,
}: MagpieCardGridProps): React.ReactElement {
  // The chrome controls (drag handle + chevron + hide) only render
  // when the parent owns manifest state. Otherwise there's no
  // consumer for the mutations and surfacing the controls would be
  // dishonest UX.
  const chromeEnabled = onManifestChange !== undefined
  const currentManifest = manifest ?? []

  // Build a `Map<id, element>` from JSX children so the manifest-
  // ordered iteration below can look each card up by id.
  //
  // Children are identified by a string `props.id`, NOT by
  // `child.type === MagpieCard`. Real-world cards are usually
  // wrapper components (e.g. `<CacheEfficiencyCard range="7d" />`
  // whose render returns a `<MagpieCard id="cache-efficiency" ...>`).
  // A type-equality check would reject those wrappers because their
  // `.type` is the function reference, not `MagpieCard`. Reading the
  // id off `child.props.id` is the contract: cards (direct or
  // wrapped) MUST set `id`, and wrappers MUST accept and forward the
  // `MagpieCardGridForwardedProps` bag onto their internal
  // `<MagpieCard>` or chrome mutations get applied to a function
  // that ignores them.
  //
  // Elements without a string `id` are silently dropped — they
  // can't be addressed by the manifest, and accepting them would
  // make the rendered order ambiguous.
  const cardElementsById = new Map<string, React.ReactElement>()
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    const cardId = (child.props as { id?: unknown }).id
    if (typeof cardId !== 'string') return
    cardElementsById.set(cardId, child)
  })

  // Effective manifest = current manifest order + synthetic entries
  // for any JSX-supplied card that's not yet in the manifest. This
  // is what drives both render order and the SortableContext's
  // `items` array. Synthesizing entries unconditionally (not just
  // when chrome is on) ensures cards without a manifest entry still
  // render in JSX order even on chrome-less grids — without the
  // synthesis those cards would be silently dropped.
  const childCardIds = Array.from(cardElementsById.keys())
  const effectiveManifest = buildEffectiveManifest(
    currentManifest,
    childCardIds,
  )
  // Manifest visible to dnd-kit: filter out hidden AND removed cards from
  // the sortable items list AND the render list. Both stay in the manifest
  // (hidden so its position is remembered for restore; removed as a
  // resurrection-blocking tombstone) but are absent from the live DOM.
  const visibleManifestEntries = effectiveManifest.filter(
    (manifestEntry) =>
      manifestEntry.hidden !== true && manifestEntry.removed !== true,
  )
  const sortableItemIds = visibleManifestEntries.map(
    (manifestEntry) => manifestEntry.id,
  )

  // Render order = manifest order for entries that have a card;
  // any cards not in the manifest fall through to the
  // passthrough-children list (handled separately above).
  const orderedCards = visibleManifestEntries
    .map((manifestEntry) => {
      const cardElement = cardElementsById.get(manifestEntry.id)
      if (cardElement === undefined) return null
      return { manifestEntry, cardElement }
    })
    .filter(
      (
        value,
      ): value is {
        manifestEntry: MagpieCardManifestEntry
        cardElement: React.ReactElement
      } => value !== null,
    )

  // When the section opts into stretch, precompute each card's effective
  // column span so rows fill the grid width (pinned cards hold; unpinned
  // share the remainder by weight). `null` when stretch is off — cards
  // then render at their raw declared span.
  const stretchedColSpans = stretch
    ? computeStretchedColSpans(
        orderedCards.map((orderedCard) => orderedCard.manifestEntry),
        IMPLICIT_DEFAULT_COLSPAN,
      )
    : null

  /**
   * Builds the per-card prop overrides the grid wants to merge into
   * its cloned child: span overrides from the manifest, collapsed
   * flag, and chrome callbacks (collapse/hide) when chrome is
   * enabled. Drag-handle props are NOT injected here — they come
   * from the {@link SortableMagpieCard} wrapper below, which has
   * access to `useSortable`'s output.
   */
  function buildOverridesForCard(
    manifestEntry: MagpieCardManifestEntry,
  ): Partial<MagpieCardProps> {
    const overrides: Partial<MagpieCardProps> = {}
    // Edit mode is a grid-wide flag, not a per-entry one, but it rides
    // the same override bag into each card so the card can pin its
    // chrome and surface edit affordances.
    overrides.isEditMode = isEditMode
    // Effective column span: the stretched value when the section opts in,
    // otherwise the raw declared span. Stretch wins because it's computed
    // from that same declared span as a weight.
    const stretchedColSpan = stretchedColSpans?.get(manifestEntry.id)
    if (stretchedColSpan !== undefined) {
      overrides.defaultColSpan = stretchedColSpan
    } else if (manifestEntry.colSpan !== undefined) {
      overrides.defaultColSpan = manifestEntry.colSpan
    }
    if (manifestEntry.rowSpan !== undefined) {
      overrides.defaultRowSpan = manifestEntry.rowSpan
    }
    if (manifestEntry.colStart !== undefined) {
      overrides.defaultColStart = manifestEntry.colStart
    }
    if (manifestEntry.rowStart !== undefined) {
      overrides.defaultRowStart = manifestEntry.rowStart
    }
    if (manifestEntry.collapsed !== undefined) {
      overrides.collapsed = manifestEntry.collapsed
    }
    // Forward the resize floors so the card can disable its `-` controls at
    // the bounds. Both default to 1 in the card if absent.
    if (manifestEntry.minColSpan !== undefined) {
      overrides.minColSpan = manifestEntry.minColSpan
    }
    if (manifestEntry.minRowSpan !== undefined) {
      overrides.minRowSpan = manifestEntry.minRowSpan
    }
    if (chromeEnabled) {
      overrides.onCollapsedChange = (nextCollapsed: boolean): void =>
        onManifestChange(
          setEntryField(
            effectiveManifest,
            manifestEntry.id,
            'collapsed',
            nextCollapsed,
          ),
        )
      overrides.onHide = (): void =>
        onManifestChange(
          setEntryField(effectiveManifest, manifestEntry.id, 'hidden', true),
        )
      // Remove = permanent drop. Sets the `removed` tombstone (not `hidden`),
      // so the card leaves render AND the restore pill, and the entry persists
      // so the default-merge can't resurrect it on reload.
      overrides.onRemove = (): void =>
        onManifestChange(
          setEntryField(effectiveManifest, manifestEntry.id, 'removed', true),
        )
      // Resize: the card emits a +1/-1 column intent; the grid clamps to
      // [minColSpan, 12], pins the card, and writes the new manifest. The
      // card only renders the +/- controls in edit mode (see MagpieCard).
      // Gated on `draggable` so explicit-placement sections (Live, with
      // hand-tuned colStart geometry) are NOT freely resizable — growing
      // a colStart-pinned card would overlap its neighbours.
      if (draggable) {
        overrides.onResize = (delta: number): void =>
          handleResize(manifestEntry.id, delta)
        // Compute the +/- enabled flags from the STORED span weight (the same
        // value handleResize clamps against), NOT the stretched display span
        // the card receives as defaultColSpan. Otherwise a stretched tile
        // (weight 3 shown as 4) would render an enabled `-` that clamps back
        // to 3 and silently no-ops.
        const storedColSpan = manifestEntry.colSpan ?? IMPLICIT_DEFAULT_COLSPAN
        const floor = manifestEntry.minColSpan ?? MAGPIE_DEFAULT_MIN_COLSPAN
        overrides.canShrink = storedColSpan > floor
        overrides.canGrow = storedColSpan < MAGPIE_GRID_COLUMN_COUNT
        // Height resize — symmetric with width but on the row axis. The card
        // emits a +1/-1 row intent; the grid clamps to [minRowSpan, 8]. Row
        // span does NOT participate in proportional stretch (which is a
        // column-axis concern), so the stored rowSpan IS the display rowSpan —
        // no stretch/display split to guard against here, unlike the columns.
        overrides.onResizeRow = (delta: number): void =>
          handleResizeRow(manifestEntry.id, delta)
        const storedRowSpan = manifestEntry.rowSpan ?? IMPLICIT_DEFAULT_ROWSPAN
        const rowFloor = manifestEntry.minRowSpan ?? MAGPIE_DEFAULT_MIN_ROWSPAN
        overrides.canShrinkRow = storedRowSpan > rowFloor
        overrides.canGrowRow = storedRowSpan < MAGPIE_GRID_MAX_ROWSPAN
      }
      // Move-to-section menu: forward the destination list + a per-card
      // handler that closes over this card's id. The page supplies these
      // only for sections whose cards may relocate (not Live), so the
      // control simply doesn't render where it shouldn't. The card gates
      // the menu on edit mode itself.
      if (moveTargets !== undefined && onMoveCard !== undefined) {
        overrides.moveTargets = moveTargets
        overrides.onMoveTo = (targetId: string): void =>
          onMoveCard(manifestEntry.id, targetId)
      }
    }
    return overrides
  }

  /**
   * Applies a resize intent to one card: clamps `currentColSpan + delta`
   * to `[minColSpan, MAGPIE_GRID_COLUMN_COUNT]`, marks the card `pinned`
   * (so proportional stretch holds its width), and emits the new
   * manifest. A no-op when the clamp leaves the span unchanged (already
   * at a bound) so we don't churn state or pin a card the user didn't
   * actually resize.
   *
   * @param cardId - The card whose span changes.
   * @param delta - Column step, normally +1 (grow) or -1 (shrink).
   */
  function handleResize(cardId: string, delta: number): void {
    if (!chromeEnabled) return
    const targetEntry = effectiveManifest.find(
      (manifestEntry) => manifestEntry.id === cardId,
    )
    if (targetEntry === undefined) return
    const currentColSpan = targetEntry.colSpan ?? IMPLICIT_DEFAULT_COLSPAN
    const floor = targetEntry.minColSpan ?? MAGPIE_DEFAULT_MIN_COLSPAN
    const requested = currentColSpan + delta
    // Clamp into [floor, 12]. Math.min/max keeps it an integer in range;
    // the cast is safe because both bounds are valid MagpieCardColSpan
    // values and the result lies between them.
    const clamped = Math.max(
      floor,
      Math.min(MAGPIE_GRID_COLUMN_COUNT, requested),
    ) as MagpieCardColSpan
    if (clamped === currentColSpan) return
    const nextManifest = effectiveManifest.map((manifestEntry) =>
      manifestEntry.id === cardId
        ? { ...manifestEntry, colSpan: clamped, pinned: true }
        : manifestEntry,
    )
    onManifestChange(nextManifest)
  }

  /**
   * Applies a height-resize intent to one card: clamps `currentRowSpan + delta`
   * to `[minRowSpan, MAGPIE_GRID_MAX_ROWSPAN]` and emits the new manifest. A
   * no-op when the clamp leaves the span unchanged (already at a bound) so we
   * don't churn state for a resize the user couldn't actually make.
   *
   * The row axis has no `pinned` equivalent: proportional stretch redistributes
   * the *column* axis only, so a card's `rowSpan` is always exactly what the
   * manifest stores — there is no stretched-vs-stored split to reconcile.
   *
   * @param cardId - The card whose row span changes.
   * @param delta - Row step, normally +1 (taller) or -1 (shorter).
   */
  function handleResizeRow(cardId: string, delta: number): void {
    if (!chromeEnabled) return
    const targetEntry = effectiveManifest.find(
      (manifestEntry) => manifestEntry.id === cardId,
    )
    if (targetEntry === undefined) return
    const currentRowSpan = targetEntry.rowSpan ?? IMPLICIT_DEFAULT_ROWSPAN
    const floor = targetEntry.minRowSpan ?? MAGPIE_DEFAULT_MIN_ROWSPAN
    const requested = currentRowSpan + delta
    // Clamp into [floor, 8]. Math.min/max keeps it an integer in range; the
    // cast is safe because both bounds are valid MagpieCardSpan values and the
    // result lies between them.
    const clamped = Math.max(
      floor,
      Math.min(MAGPIE_GRID_MAX_ROWSPAN, requested),
    ) as MagpieCardSpan
    if (clamped === currentRowSpan) return
    const nextManifest = effectiveManifest.map((manifestEntry) =>
      manifestEntry.id === cardId
        ? { ...manifestEntry, rowSpan: clamped }
        : manifestEntry,
    )
    onManifestChange(nextManifest)
  }

  // Sensors: PointerSensor with a small activation distance so a
  // single click on the drag handle doesn't accidentally initiate a
  // drag. KeyboardSensor wires the handle's keyboard activation
  // path (Space to pick up, arrow keys to move, Space again to
  // drop) — a11y is non-optional for chrome operations.
  // SECURITY/UX nuance: useSensors must be called every render with
  // the same sensor list, so we register both even when chrome is
  // disabled. They're inert outside a DndContext.
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: DRAG_POINTER_ACTIVATION_DISTANCE_PX },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  /**
   * Handler for `DndContext`'s `onDragEnd`. Computes the new
   * manifest by moving the dragged entry from its current position
   * to the drop target's position, then emits the result via
   * `onManifestChange`. No-op when chrome is disabled (the
   * DndContext isn't mounted in that case, but the callback type
   * still requires this to be defined).
   */
  function handleDragEnd(event: DragEndEvent): void {
    if (!chromeEnabled) return
    // Defense-in-depth: with `draggable={false}` the drag handle is
    // suppressed so no drag can start, but guard the handler anyway
    // so an out-of-band drag (e.g. keyboard activation on a handle
    // some future code path forgets to suppress) can't reorder the
    // manifest while the section is supposed to be pinned.
    if (!draggable) return
    const { active, over } = event
    if (over === null || active.id === over.id) return
    const oldIndex = effectiveManifest.findIndex(
      (manifestEntry) => manifestEntry.id === active.id,
    )
    const newIndex = effectiveManifest.findIndex(
      (manifestEntry) => manifestEntry.id === over.id,
    )
    if (oldIndex === -1 || newIndex === -1) return
    const reordered = arrayMove([...effectiveManifest], oldIndex, newIndex)
    onManifestChange(reordered)
  }

  // Surface the "N cards hidden" pill only when the parent is in
  // control AND something is actually hidden. Without a manifest
  // mutator there's no way to restore, so we don't tempt the user.
  const hiddenIds: string[] = chromeEnabled
    ? effectiveManifest
        .filter((manifestEntry) => manifestEntry.hidden === true)
        .map((manifestEntry) => manifestEntry.id)
    : []

  // The rendered grid body. When chrome is enabled each card is
  // wrapped in a SortableMagpieCard (which calls useSortable and
  // injects ref+style+handle-props); otherwise we just clone with
  // span/collapsed overrides directly.
  const gridBody: React.ReactNode = (
    <div
      className={mergeClassNames(
        // Row tracks size by content (`grid-auto-rows: auto` is the
        // implicit default) so a fully-collapsed row shrinks to the
        // height of its headers instead of holding the 120px
        // baseline. Each expanded {@link MagpieCard} enforces its
        // own per-rowSpan `min-height` so the baseline survives
        // wherever an expanded card lives.
        'grid grid-cols-1 gap-4 md:grid-cols-12',
      )}
      data-magpie-card-grid
    >
      {orderedCards.map(({ manifestEntry, cardElement }) => {
        const overrides = buildOverridesForCard(manifestEntry)
        if (!chromeEnabled) {
          // No chrome → no drag → clone directly. Skip the sortable
          // wrapper entirely; nothing inside it would matter. The
          // `key` prop is mandatory because we're rendering inside a
          // `.map()` — without it React warns and reconciliation
          // gets fragile when manifest order changes.
          // Cast: cardElement is React.ReactElement (unknown props
          // because wrapper components are valid children), but
          // overrides is `Partial<MagpieCardProps>` — the wrapper's
          // forwarding contract closes the gap at runtime.
          return cloneElement(cardElement, {
            ...overrides,
            key: manifestEntry.id,
          } as Partial<MagpieCardProps>)
        }
        return (
          <SortableMagpieCard
            key={manifestEntry.id}
            card={cardElement}
            cardId={manifestEntry.id}
            overrides={overrides}
            draggable={draggable}
          />
        )
      })}
    </div>
  )

  return (
    <div>
      {chromeEnabled ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={sortableItemIds}
            strategy={rectSortingStrategy}
          >
            {gridBody}
          </SortableContext>
        </DndContext>
      ) : (
        gridBody
      )}
      {hiddenIds.length > 0 && onManifestChange !== undefined && (
        <HiddenCardsPill
          hiddenIds={hiddenIds}
          manifest={effectiveManifest}
          onManifestChange={onManifestChange}
        />
      )}
    </div>
  )
}
