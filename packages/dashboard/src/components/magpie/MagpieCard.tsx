import type { DraggableAttributes } from '@dnd-kit/core'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderInput,
  GripVertical,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { mergeClassNames } from '@/components/ui/utils'

/**
 * One destination offered by a card's edit-mode "Move to section" menu.
 * Deliberately generic (`id` + `label`) so the card primitive stays
 * domain-agnostic — the Main page maps its sections to these, but the
 * card neither knows nor cares that a target is a "section".
 */
export interface MagpieCardMoveTarget {
  /** Opaque id passed back to {@link MagpieCardProps.onMoveTo} on select. */
  id: string
  /** Human-readable label shown in the menu. */
  label: string
}

/**
 * Bag of `@dnd-kit/sortable` props the grid threads into the card so the
 * drag handle can hook into the active SortableContext. `attributes`
 * carries `role`/`aria-*` for the handle; `listeners` carries the
 * pointer/keyboard event handlers that initiate a drag. We keep the
 * shape opaque (Record-typed listeners) so this file doesn't depend
 * on dnd-kit's internal `SyntheticListenerMap` type which isn't part
 * of the package's public type surface.
 */
export interface MagpieCardDragHandleProps {
  /** Aria/role attributes spread onto the drag-handle button. */
  attributes: DraggableAttributes
  /** Pointer + keyboard listeners spread onto the drag-handle button. */
  listeners: Record<string, (event: unknown) => void> | undefined
}

/**
 * The exact set of props {@link MagpieCardGrid} injects into each
 * card via `cloneElement` to drive layout, lifecycle chrome, and
 * drag-to-rearrange. Real-world cards are usually wrapper components
 * (e.g. `CacheEfficiencyCard` returns `<MagpieCard ...>`) — those
 * wrappers must accept this bag and **spread it onto their internal
 * MagpieCard** or the grid's mutations land on a function that
 * ignores them.
 *
 * Encoding the contract once (instead of per-wrapper rest-spread
 * `Partial<MagpieCardProps>`) keeps the surface explicit: a wrapper
 * that forgets to forward this bag breaks chrome controls, and the
 * type name documents the cause.
 */
export interface MagpieCardGridForwardedProps {
  /** Outer wrapper ref for dnd-kit collision detection. */
  setNodeRef?: MagpieCardProps['setNodeRef']
  /** Inline transform/transition style during a drag. */
  wrapperStyle?: MagpieCardProps['wrapperStyle']
  /** Sortable bag for the drag-handle button. */
  dragHandleProps?: MagpieCardProps['dragHandleProps']
  /** Visual dim hint while a drag is in progress. */
  isDragging?: MagpieCardProps['isDragging']
  /** Controlled collapsed flag. */
  collapsed?: MagpieCardProps['collapsed']
  /** Chevron-click handler — its presence renders the chevron. */
  onCollapsedChange?: MagpieCardProps['onCollapsedChange']
  /** Hide-button handler — its presence renders the button. */
  onHide?: MagpieCardProps['onHide']
  /** Remove-button handler — its presence renders the button. */
  onRemove?: MagpieCardProps['onRemove']
  /** Edit-mode flag — when true the card keeps its chrome cluster
   *  persistently visible (instead of hover-reveal) and surfaces edit
   *  affordances. */
  isEditMode?: MagpieCardProps['isEditMode']
  /** Resize floor (columns) — disables the width `-` control at the bound. */
  minColSpan?: MagpieCardProps['minColSpan']
  /** Resize floor (rows) — disables the height `-` control at the bound. */
  minRowSpan?: MagpieCardProps['minRowSpan']
  /** Whether the width `-` control is enabled — computed by the grid from the
   *  STORED span weight (pre-stretch), so it matches what `onResize` clamps
   *  against rather than the stretched display span. */
  canShrink?: MagpieCardProps['canShrink']
  /** Whether the width `+` control is enabled — computed from the stored span. */
  canGrow?: MagpieCardProps['canGrow']
  /** Whether the height `-` control is enabled — computed from the stored
   *  rowSpan (the row axis has no stretch, so stored equals displayed). */
  canShrinkRow?: MagpieCardProps['canShrinkRow']
  /** Whether the height `+` control is enabled — computed from the stored
   *  rowSpan. */
  canGrowRow?: MagpieCardProps['canGrowRow']
  /** Width-resize intent handler — its presence (plus edit mode) renders the
   *  width +/- controls. */
  onResize?: MagpieCardProps['onResize']
  /** Height-resize intent handler — its presence (plus edit mode) renders the
   *  height +/- controls. */
  onResizeRow?: MagpieCardProps['onResizeRow']
  /** Destinations for the edit-mode "Move to section" menu. */
  moveTargets?: MagpieCardProps['moveTargets']
  /** Move-to-target handler — with `moveTargets` + edit mode, renders
   *  the move menu. */
  onMoveTo?: MagpieCardProps['onMoveTo']
  /** Manifest override of the card's column footprint. */
  defaultColSpan?: MagpieCardProps['defaultColSpan']
  /** Manifest override of the card's row footprint. */
  defaultRowSpan?: MagpieCardProps['defaultRowSpan']
  /** Manifest override of the card's explicit column-start. */
  defaultColStart?: MagpieCardProps['defaultColStart']
  /** Manifest override of the card's explicit row-start. */
  defaultRowStart?: MagpieCardProps['defaultRowStart']
}

/**
 * Row-axis footprint a {@link MagpieCard} occupies inside a
 * {@link MagpieCardGrid} — used for `rowSpan` and `rowStart`. Rows are a
 * fixed **120px** baseline (see the height tables below); a card never
 * declares more than eight row-tracks of height, so this stays 1–8.
 *
 * The 120px unit is half the original 240px row: halving the unit (and
 * doubling every card's declared span to keep current layouts looking the
 * same) doubles the available height steps, so a card can now be sized in
 * 120px increments instead of 240px. The column axis is wider — see
 * {@link MagpieCardColSpan}.
 */
export type MagpieCardSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

/**
 * Column-axis footprint — used for `colSpan` and `colStart`. The grid is
 * a **12-column** base at `md+` (widened from 4 in #338 so cards can be
 * sized in twelfths — thirds, quarters, "a little wider than half"), so
 * a span of `12` fills the row. The column lookup tables below carry an
 * entry per 1–12; an out-of-range value falls through to the mobile
 * single-column default rather than throwing.
 */
export type MagpieCardColSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12

/**
 * Props for {@link MagpieCard}. `id` is load-bearing: it's both the
 * anchor target for `#card-foo` deep links AND the manifest key the
 * grid uses to match per-card overrides. Card identity is stable
 * across re-renders by contract.
 *
 * `defaultColSpan` / `defaultRowSpan` declare the card's preferred
 * footprint. The grid honours these defaults when no manifest entry
 * is supplied; with a manifest, the entry's `colSpan` / `rowSpan`
 * override the defaults. The dual-source-of-truth design (prop
 * default + manifest override) is what keeps drag/hide layouts
 * additive: today's JSX still works, tomorrow's manifest can
 * supersede without a breaking API change.
 *
 * `actions` slots into the right side of the header for refresh
 * buttons, filter chips, etc. The collapse chevron and hide button
 * (when wired) render before the `actions` slot so the chrome
 * controls stay together.
 *
 * `collapsed` + `onCollapsedChange` make the card a controlled
 * collapsible: when `onCollapsedChange` is supplied, the chevron
 * renders and emits the toggled value. The card itself doesn't keep
 * collapsed state — the grid (or whoever holds the manifest) owns
 * it. Same shape for `onHide` — supplying it adds the hide button;
 * omitting it leaves no hide control.
 */
export interface MagpieCardProps {
  /**
   * Stable identifier for the card. Becomes the DOM `id` attribute on
   * the outer wrapper (so `#card-foo` anchor links resolve) and the
   * manifest key the grid looks up. Must be unique within a grid.
   */
  id: string
  /** Title shown in the card header. */
  title: string
  /** Optional subtitle / one-line context shown beneath the title. */
  subtitle?: string
  /**
   * Optional right-side header slot — useful for refresh buttons,
   * filter chips, links. Rendered after the title block on the same
   * row, separated by a flex gap.
   */
  actions?: React.ReactNode
  /** Default column footprint (1–12); defaults to `3` (a quarter of the
   *  12-column grid) when unset, so a card placed without an explicit
   *  span renders at quarter-width rather than 1/12. Grid honours this
   *  unless a manifest entry overrides. */
  defaultColSpan?: MagpieCardColSpan
  /** Default row footprint (1–8). Each row is a fixed 120px base height
   *  declared by the surrounding grid; defaults to 2 (= 240px). */
  defaultRowSpan?: MagpieCardSpan
  /**
   * Explicit column-start placement (1–12) at md+ breakpoints. When
   * supplied, the card pins to that column instead of taking the
   * next-available auto-placement slot. Used to express precise
   * layouts where two cards stack vertically in the same column
   * (e.g. card A at colStart=1 rowSpan=1, card B at colStart=1
   * rowSpan=1 lands in row 2 of col 1). Below md, the grid is
   * single-column so this is ignored.
   */
  defaultColStart?: MagpieCardColSpan
  /**
   * Explicit row-start placement (1–8) at md+ breakpoints.
   * Symmetric with {@link MagpieCardProps.defaultColStart}. CSS
   * Grid's auto-placement cursor never back-fills; when a section
   * needs precise vertical geometry (e.g. two cards at row 1, one
   * at row 2 spanning multiple cols), row-start is the only way to
   * pin them. Below md the grid is single-column so this is
   * ignored.
   */
  defaultRowStart?: MagpieCardSpan
  /**
   * Controlled collapsed state. When true, the card's body is not
   * rendered — only the header stays visible. The grid footprint is
   * unchanged (the card still occupies its declared rowSpan ×
   * 120px), so mixed rows keep a clean baseline.
   */
  collapsed?: boolean
  /**
   * Emitted when the user clicks the collapse chevron. Supplying
   * this prop is what causes the chevron to render — without it,
   * the chevron is omitted and the card behaves like a non-
   * collapsible panel. The grid (or whoever holds the manifest)
   * persists the new value.
   */
  onCollapsedChange?: (next: boolean) => void
  /**
   * Emitted when the user clicks the hide button. Supplying this
   * prop is what causes the button to render. The grid removes
   * the card from view via its manifest; the JSX stays mounted
   * unless the manifest also un-mounts it.
   */
  onHide?: () => void
  /**
   * Remove-button handler — its presence renders a trash button in the
   * chrome. Distinct from {@link MagpieCardProps.onHide}: hide is a
   * reversible "tuck away" (the grid keeps the entry and offers a restore
   * pill), whereas remove takes the card off the page for good — the grid
   * tombstones the manifest entry so it doesn't resurrect, and there's no
   * restore pill. (Re-adding a removed card is a future "manage cards"
   * picker; until then removal is one-way.)
   */
  onRemove?: () => void
  /**
   * Ref callback applied to the card's outer wrapper div. The grid's
   * sortable layer needs a handle to the DOM node so `@dnd-kit`'s
   * collision detection can locate the card during a drag. When
   * omitted, no ref is attached (drag is disabled for this card).
   */
  setNodeRef?: (node: HTMLElement | null) => void
  /**
   * Inline style applied to the outer wrapper div. The grid's
   * sortable layer writes the CSS `transform` + `transition` values
   * here while a drag is in progress so the card visibly follows the
   * pointer. When omitted, no inline style is applied.
   */
  wrapperStyle?: React.CSSProperties
  /**
   * Sortable bag (aria attributes + pointer/keyboard listeners) for
   * the drag handle button. Supplying this prop is what causes the
   * grip-icon handle to render; without it, no handle button appears
   * and the card is positionally fixed. The handle sits at the very
   * left of the header chrome so it's reachable without overlapping
   * the title.
   */
  dragHandleProps?: MagpieCardDragHandleProps
  /**
   * Hint that the card is currently being dragged. The grid passes
   * this so the card can dim itself (visual feedback the drop hasn't
   * landed yet). Purely cosmetic — does not affect grid math.
   */
  isDragging?: boolean
  /**
   * When true, the page is in layout-edit mode: the card's chrome
   * cluster (drag handle, chevron, hide) stays persistently visible
   * rather than revealing only on hover/focus, and edit-only
   * affordances (resize controls) render. Read mode (`false`, the
   * default) keeps the hover-reveal behaviour so the chrome doesn't
   * clutter the dashboard at rest.
   */
  isEditMode?: boolean
  /**
   * Resize floor in columns. The width `-` control is disabled once
   * the card's current span reaches this value, so a resize can't
   * shrink the card below its content's usable minimum. Only consulted
   * when {@link MagpieCardProps.onResize} is wired and the card is in
   * edit mode; defaults to 1.
   */
  minColSpan?: MagpieCardColSpan
  /**
   * Resize floor in rows. The height `-` control is disabled once the card's
   * current row span reaches this value, so a resize can't shrink a card below
   * the height its body needs to read (a chart squeezed to one row). Only
   * consulted when {@link MagpieCardProps.onResizeRow} is wired and the card is
   * in edit mode; defaults to 1. Symmetric with {@link MagpieCardProps.minColSpan}.
   */
  minRowSpan?: MagpieCardSpan
  /**
   * Whether the width `-` / `+` resize controls are enabled. When the grid
   * wires resize it computes these from the card's **stored** span weight
   * (pre-stretch) — the same value {@link MagpieCardProps.onResize}'s clamp
   * compares against — so an enabled button always produces a real change. If
   * omitted (a card used outside the grid), they fall back to comparing
   * `defaultColSpan` against the floor / 12, which is correct when no stretch
   * is in play.
   */
  canShrink?: boolean
  canGrow?: boolean
  /**
   * Whether the height `-` / `+` resize controls are enabled. Computed by the
   * grid from the card's stored `rowSpan`. The row axis has no proportional
   * stretch, so stored equals displayed — no display-span split to guard
   * against. If omitted, they fall back to comparing `defaultRowSpan` against
   * the floor / 4.
   */
  canShrinkRow?: boolean
  canGrowRow?: boolean
  /**
   * Width-resize intent handler. Supplying it (together with edit mode)
   * renders the width `-` / `+` controls in the chrome cluster. The card
   * emits a column delta (`-1` narrower, `+1` wider); the grid owns the
   * clamp to `[minColSpan, 12]` and the pin. The card never mutates its
   * own span — it only signals intent.
   */
  onResize?: (delta: number) => void
  /**
   * Height-resize intent handler. Supplying it (together with edit mode)
   * renders the height `-` / `+` controls in the chrome cluster. The card
   * emits a row delta (`-1` shorter, `+1` taller); the grid owns the clamp
   * to `[minRowSpan, 4]`. Symmetric with {@link MagpieCardProps.onResize} on
   * the row axis — the card only signals intent.
   */
  onResizeRow?: (delta: number) => void
  /**
   * Destinations for the edit-mode "Move to section" menu. When this is
   * non-empty AND {@link MagpieCardProps.onMoveTo} is supplied AND the card
   * is in edit mode, a folder-in icon renders in the chrome cluster; it
   * opens a small menu of these labels. Cross-section relocation on the
   * Main page is a button (not a drag) — this is that button's data.
   */
  moveTargets?: readonly MagpieCardMoveTarget[]
  /**
   * Emitted with a target id when the user picks a destination from the
   * move menu. The owner (the Main page) performs the relocation; the card
   * only signals intent, mirroring {@link MagpieCardProps.onResize}.
   */
  onMoveTo?: (targetId: string) => void
  /** Card body. Renders inside a thin border directly below the
   *  header. The body's overflow behaviour is whatever the body
   *  itself declares — the card does not inject `overflow-auto`,
   *  so a long body either grows the card or relies on the body's
   *  own scroll wrapper. */
  children: React.ReactNode
}

/**
 * Static Tailwind class lookup for column span. Tailwind's JIT
 * compiler scans source files for literal class strings, so
 * `col-span-${n}` would not be extracted; an explicit table keeps the
 * classes in plain text the compiler can see.
 */
const COL_SPAN_CLASS: Record<MagpieCardColSpan, string> = {
  1: 'md:col-span-1',
  2: 'md:col-span-2',
  3: 'md:col-span-3',
  4: 'md:col-span-4',
  5: 'md:col-span-5',
  6: 'md:col-span-6',
  7: 'md:col-span-7',
  8: 'md:col-span-8',
  9: 'md:col-span-9',
  10: 'md:col-span-10',
  11: 'md:col-span-11',
  12: 'md:col-span-12',
}

/**
 * Static Tailwind class lookup for row span. Single-row spans (`1`)
 * are the default — the entry is included for symmetry with
 * `COL_SPAN_CLASS` so the call site can write
 * `ROW_SPAN_CLASS[rowSpan]` uniformly.
 */
const ROW_SPAN_CLASS: Record<MagpieCardSpan, string> = {
  1: 'row-span-1',
  2: 'row-span-2',
  3: 'row-span-3',
  4: 'row-span-4',
  5: 'row-span-5',
  6: 'row-span-6',
  7: 'row-span-7',
  8: 'row-span-8',
}

/**
 * Per-rowSpan minimum-height class applied to the EXPANDED card
 * wrapper. The base row height of **120px** (the layout's "1 row tall"
 * unit, halved from the original 240px to double the height steps) is
 * encoded here rather than on the grid's `grid-auto-rows` so that
 * COLLAPSED cards can shrink below it — the wrapper drops the
 * min-height when `collapsed: true`, and the grid's row tracks size
 * from content (`grid-auto-rows: auto` is the implicit default in
 * {@link MagpieCardGrid}).
 *
 * Values are Tailwind standard-scale spacing multiples (each unit =
 * `--spacing` = 0.25rem = 4px at the default scale). The mapping
 * bakes in the inter-row gap (`gap-4` = 16px) so multi-row spans
 * land exactly on `rowSpan × 120 + (rowSpan - 1) × 16`:
 *
 * - rowSpan 1: 120px = 30 × 4px → `md:min-h-30`
 * - rowSpan 2: 256px = 64 × 4px → `md:min-h-64`
 * - rowSpan 3: 392px = 98 × 4px → `md:min-h-98`
 * - rowSpan 4: 528px = 132 × 4px → `md:min-h-132`
 * - rowSpan 5: 664px = 166 × 4px → `md:min-h-166`
 * - rowSpan 6: 800px = 200 × 4px → `md:min-h-200`
 * - rowSpan 7: 936px = 234 × 4px → `md:min-h-234`
 * - rowSpan 8: 1072px = 268 × 4px → `md:min-h-268`
 *
 * (A card that was rowSpan N at the old 240px unit becomes rowSpan 2N
 * here; its height grows by the now-interior row gaps — 16px × N — which
 * is unavoidable with a shared `gap-4` and imperceptible in practice.)
 *
 * Tailwind JIT requires literal classnames, hence the static table.
 * The `md:` prefix scopes the constraint to viewports `≥ md` —
 * mobile (`< md`) is single-column and content-sized, no forced
 * per-card height.
 */
const EXPANDED_MIN_HEIGHT_CLASS: Record<MagpieCardSpan, string> = {
  1: 'md:min-h-30',
  2: 'md:min-h-64',
  3: 'md:min-h-98',
  4: 'md:min-h-132',
  5: 'md:min-h-166',
  6: 'md:min-h-200',
  7: 'md:min-h-234',
  8: 'md:min-h-268',
}

/**
 * Static Tailwind class lookup for the *maximum* card height per
 * declared rowSpan. Mirrors {@link EXPANDED_MIN_HEIGHT_CLASS} so a
 * card stays within its declared geometry rather than sprawling to
 * its content's natural height — long lists (Memory, Tool Errors,
 * Sessions table) scroll inside the body via `overflow-y-auto`
 * rather than pushing the page down to several thousand pixels.
 *
 * Values match the min-height table exactly so an expanded card is
 * exactly `rowSpan × 120 + (rowSpan − 1) × 16` pixels tall, with the
 * body region taking whatever remains after the chrome (header +
 * chrome cluster). Without this lookup, an operator visiting a page
 * with a long-content card saw 3000+px of card and the rest of the
 * page lived below the fold.
 */
const EXPANDED_MAX_HEIGHT_CLASS: Record<MagpieCardSpan, string> = {
  1: 'md:max-h-30',
  2: 'md:max-h-64',
  3: 'md:max-h-98',
  4: 'md:max-h-132',
  5: 'md:max-h-166',
  6: 'md:max-h-200',
  7: 'md:max-h-234',
  8: 'md:max-h-268',
}

/**
 * Static Tailwind class lookup for explicit column-start placement.
 * Lets a card override the grid's auto-placement so an exact
 * geometric layout can be expressed (e.g. one card pinned to col 1
 * row 1, another to col 1 row 2 — vertical stacking inside a 4-col
 * grid). Used by sections like Live where two cards share a column.
 *
 * Like the other static tables here, Tailwind's JIT requires literal
 * classnames so we can't compose `md:col-start-${n}` at the call
 * site; the explicit table keeps the classes in plain text the
 * compiler can extract.
 */
const COL_START_CLASS: Record<MagpieCardColSpan, string> = {
  1: 'md:col-start-1',
  2: 'md:col-start-2',
  3: 'md:col-start-3',
  4: 'md:col-start-4',
  5: 'md:col-start-5',
  6: 'md:col-start-6',
  7: 'md:col-start-7',
  8: 'md:col-start-8',
  9: 'md:col-start-9',
  10: 'md:col-start-10',
  11: 'md:col-start-11',
  12: 'md:col-start-12',
}

/**
 * Static Tailwind class lookup for explicit row-start placement.
 * Symmetric companion to {@link COL_START_CLASS}. Without
 * `row-start`, CSS Grid's auto-placement cursor advances past
 * already-filled cells but doesn't back-fill earlier rows (the grid
 * intentionally avoids `grid-auto-flow: dense` so hiding a card
 * doesn't reshuffle the layout). When a section needs explicit
 * geometry — e.g. ClaudeStatus AND LiveSessions both starting at
 * row 1 while AccountSwitcher sits at row 1 col 1 — explicit
 * row-start is the only way to pin them.
 */
const ROW_START_CLASS: Record<MagpieCardSpan, string> = {
  1: 'md:row-start-1',
  2: 'md:row-start-2',
  3: 'md:row-start-3',
  4: 'md:row-start-4',
  5: 'md:row-start-5',
  6: 'md:row-start-6',
  7: 'md:row-start-7',
  8: 'md:row-start-8',
}

/**
 * Pixel size for the chrome-control icons (grip + chevron + hide-X)
 * in the card header. Named per `naming-and-style.md`'s
 * no-magic-numbers rule: the lucide `size` prop wants a numeric
 * literal, and the four chrome buttons (drag handle, chevron-up,
 * chevron-down, X) should resize together if this ever changes
 * (e.g. denser variant) — a single named constant is the seam.
 */
const CARD_CHROME_ICON_SIZE_PX = 14

/**
 * The grid's `md+` column count — the ceiling the `+` resize control
 * stops at (a card can't span more than the grid's full width). Mirrors
 * {@link MagpieCardGrid}'s `MAGPIE_GRID_COLUMN_COUNT`; both move together
 * if the grid ever re-widens. Local copy here so the card can disable its
 * own control without importing grid internals.
 */
const MAGPIE_GRID_COLUMN_COUNT = 12

/**
 * Default resize floor when a card declares no `minColSpan`. Mirrors
 * {@link MagpieCardGrid}'s `MAGPIE_DEFAULT_MIN_COLSPAN`.
 */
const CARD_DEFAULT_MIN_COLSPAN = 1

/**
 * The grid's maximum row span — the ceiling the height `+` resize control
 * stops at (a card can't be taller than eight 120px row-tracks ≈ the old
 * four 240px rows). Mirrors {@link MagpieCardGrid}'s `MAGPIE_GRID_MAX_ROWSPAN`;
 * both move together if the row axis ever grows. Local copy here so the card
 * can disable its own control without importing grid internals.
 */
const MAGPIE_GRID_MAX_ROWSPAN = 8

/**
 * Default height-resize floor when a card declares no `minRowSpan`. Mirrors
 * {@link MagpieCardGrid}'s `MAGPIE_DEFAULT_MIN_ROWSPAN`.
 */
const CARD_DEFAULT_MIN_ROWSPAN = 1

/**
 * Card shell with header chrome + body slot + grid-span declaration.
 * Composed inside a {@link MagpieCardGrid} which arranges multiple
 * cards according to their declared spans (and any manifest
 * overrides).
 *
 * On narrow viewports (`< md`) the column span collapses to 1 — every
 * card becomes full-width. Per-card breakpoint overrides
 * (`responsive: { md: 2, lg: 4 }`) are out of scope for the current
 * primitive; add them when a real card needs differentiated widths
 * at intermediate breakpoints.
 *
 * Collapse and hide controls render only when their respective
 * callbacks are supplied — a card without `onCollapsedChange` /
 * `onHide` renders no chrome controls. The chevron carries
 * `aria-expanded` for screen readers.
 *
 * Companion to {@link MagpieQueryCard} (the lifecycle wrapper) —
 * they compose: card chrome on the outside, query lifecycle on the
 * inside, body inside that. See `/dev/magpie-grid` for the demo.
 */
export function MagpieCard({
  id,
  title,
  subtitle,
  actions,
  // Defaults to a quarter of the 12-column grid (#338). Cards that want
  // a different footprint pass an explicit defaultColSpan; this fallback
  // is what an implicit-span card (no prop, no manifest entry) gets, and
  // 3/12 = quarter-width preserves the pre-12-col "implicit = quarter"
  // behaviour instead of rendering at a sliver of 1/12.
  defaultColSpan = 3,
  // Default 2 on the 120px half-row grid = 240px, the pre-half-row "1 row
  // tall" default. A card that declares no rowSpan (many small tiles) thus
  // keeps its original height instead of rendering at a 120px sliver.
  defaultRowSpan = 2,
  defaultColStart,
  defaultRowStart,
  collapsed = false,
  onCollapsedChange,
  onHide,
  onRemove,
  setNodeRef,
  wrapperStyle,
  dragHandleProps,
  isDragging = false,
  isEditMode = false,
  minColSpan = CARD_DEFAULT_MIN_COLSPAN,
  minRowSpan = CARD_DEFAULT_MIN_ROWSPAN,
  canShrink: canShrinkProp,
  canGrow: canGrowProp,
  canShrinkRow: canShrinkRowProp,
  canGrowRow: canGrowRowProp,
  onResize,
  onResizeRow,
  moveTargets,
  onMoveTo,
  children,
}: MagpieCardProps): React.ReactElement {
  // Local open/close state for the "Move to section" menu (edit mode).
  // Card-local because it's pure transient UI — nothing upstream needs to
  // know the menu is open.
  const [isMoveMenuOpen, setIsMoveMenuOpen] = useState(false)
  // Whether the chevron and hide button render is a function of
  // whether the callbacks are supplied — a card with neither
  // callback emits no chrome controls and looks like a plain
  // header/body panel. The drag-handle button follows the same
  // shape: it renders when its props bag is supplied, otherwise the
  // card sits in fixed grid position.
  const isCollapsible = onCollapsedChange !== undefined
  const isHideable = onHide !== undefined
  const isRemovable = onRemove !== undefined
  const isDraggable = dragHandleProps !== undefined
  // Resize controls render only in edit mode and only when the grid
  // supplied a handler. At the bounds the matching button is disabled so
  // the user can't push a card past the grid edge or below its floor.
  const isResizable = isEditMode && onResize !== undefined
  // Height-resize controls follow the same gate on the row axis: edit mode
  // plus a wired handler.
  const isRowResizable = isEditMode && onResizeRow !== undefined
  // Prefer the grid-supplied flags (computed from the STORED span weight, so
  // they match what `onResize`'s clamp acts on). Fall back to the display span
  // for standalone use where no stretch is applied. Using `defaultColSpan`
  // here directly would be wrong under stretch: a tile stretched 3→4 would
  // show an enabled `-` that clamps back to 3 and no-ops.
  const canShrink = canShrinkProp ?? defaultColSpan > minColSpan
  const canGrow = canGrowProp ?? defaultColSpan < MAGPIE_GRID_COLUMN_COUNT
  // Height flags mirror the width ones on the row axis. No stretch applies to
  // rows, so the fallback comparison against `defaultRowSpan` is always exact.
  const canShrinkRow = canShrinkRowProp ?? defaultRowSpan > minRowSpan
  const canGrowRow = canGrowRowProp ?? defaultRowSpan < MAGPIE_GRID_MAX_ROWSPAN
  // The "Move to section" menu renders only in edit mode, only when the
  // owner supplied both a handler and at least one destination. Cards in
  // non-relocatable sections (Live) get no targets → no move control.
  const isMovable =
    isEditMode &&
    onMoveTo !== undefined &&
    moveTargets !== undefined &&
    moveTargets.length > 0

  return (
    <div
      id={`card-${id}`}
      data-magpie-card-id={id}
      ref={setNodeRef}
      style={wrapperStyle}
      className={mergeClassNames(
        // The wrapper takes the default `align-self: stretch` — it
        // fills the grid cell's full row height. This is what gives
        // a row of expanded cards their equal-height alignment.
        // The visual shrink for collapsed cards is done by the
        // inner Card dropping `h-full` (below): the wrapper still
        // stretches but it has no border/bg, so the visible card
        // (the bordered <Card/> primitive) sizes to its header
        // content and the empty cell space beneath is invisible.
        'col-span-1',
        COL_SPAN_CLASS[defaultColSpan],
        ROW_SPAN_CLASS[defaultRowSpan],
        // Explicit column-start placement, applied only when the card
        // sets `defaultColStart` (or a manifest entry does). Without
        // it, the grid's auto-placement decides the column.
        defaultColStart !== undefined && COL_START_CLASS[defaultColStart],
        // Explicit row-start placement — see ROW_START_CLASS comment.
        defaultRowStart !== undefined && ROW_START_CLASS[defaultRowStart],
        // Min-height enforces the "1 row tall" baseline ONLY when
        // expanded. Collapsing drops the constraint so a row of
        // entirely-collapsed cards shrinks to header height. The
        // `md:` scoping keeps mobile (single-column) layouts
        // content-sized — operators on narrow screens shouldn't pay
        // a forced 120px per card.
        !collapsed && EXPANDED_MIN_HEIGHT_CLASS[defaultRowSpan],
        // Max-height keeps the card from sprawling past its declared
        // geometry — long lists (Memory, Tool Errors, Sessions table)
        // scroll inside the body via `overflow-y-auto` rather than
        // pushing the page down several thousand pixels. Matched to
        // min-height so an expanded card is exactly its declared row
        // size.
        !collapsed && EXPANDED_MAX_HEIGHT_CLASS[defaultRowSpan],
        // Mid-drag the card follows the pointer (transform is set
        // via wrapperStyle); we dim it so the drop target is
        // visually distinguishable from where the source was.
        isDragging && 'opacity-50',
      )}
    >
      <Card
        className={mergeClassNames(
          'group relative flex flex-col p-4',
          collapsed ? '' : 'h-full overflow-hidden',
        )}
      >
        {/*
          Chrome cluster — grip · chevron · hide-X — floats above the
          card content via absolute positioning + z-10. At rest the
          cluster has opacity-0 so the underlying content (often the
          headline `actions` slot) is fully visible in the top-right
          corner. On hover or keyboard focus-within the cluster fades
          in with its own `bg-card` backdrop + border, which guarantees
          legibility regardless of what content lives behind it.

          Positioned at top-2 right-2 inside the card's 16px padding
          so the cluster reads as "part of the card" rather than
          floating off the surface.
        */}
        {(isDraggable ||
          isCollapsible ||
          isHideable ||
          isRemovable ||
          isResizable ||
          isRowResizable ||
          isMovable) && (
          <div
            className={mergeClassNames(
              'absolute top-0 right-0 z-10 flex items-center gap-0.5 rounded-tr-card rounded-bl border-border border-b border-l bg-card p-0.5 transition-opacity duration-150',
              // Edit mode pins the cluster visible so the affordances are
              // always reachable; read mode keeps the at-rest opacity-0 +
              // hover/focus reveal so the dashboard stays uncluttered.
              isEditMode
                ? 'opacity-100'
                : 'opacity-0 focus-within:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100',
            )}
          >
            {isResizable && onResize !== undefined && (
              // Resize controls — edit-mode only. The `-`/`+` emit a
              // column delta; the grid clamps to [minColSpan, 12] and
              // pins the card. Each button disables at its bound so the
              // user can't push past the grid edge or below the floor.
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={(): void => onResize(-1)}
                  disabled={!canShrink}
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  aria-label="Make card narrower"
                  title="Narrower"
                >
                  <Minus size={CARD_CHROME_ICON_SIZE_PX} />
                </button>
                <button
                  type="button"
                  onClick={(): void => onResize(1)}
                  disabled={!canGrow}
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  aria-label="Make card wider"
                  title="Wider"
                >
                  <Plus size={CARD_CHROME_ICON_SIZE_PX} />
                </button>
              </div>
            )}
            {isRowResizable && onResizeRow !== undefined && (
              // Height-resize controls — edit-mode only. The `-`/`+` emit a row
              // delta; the grid clamps to [minRowSpan, 4]. Vertical chevron
              // icons (collapse-in / expand-out) distinguish these from the
              // horizontal width `-`/`+` sitting beside them in the cluster.
              // Each button disables at its bound so the user can't push the
              // card past the row ceiling or below its floor.
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={(): void => onResizeRow(-1)}
                  disabled={!canShrinkRow}
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  aria-label="Make card shorter"
                  title="Shorter"
                >
                  <ChevronsDownUp size={CARD_CHROME_ICON_SIZE_PX} />
                </button>
                <button
                  type="button"
                  onClick={(): void => onResizeRow(1)}
                  disabled={!canGrowRow}
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  aria-label="Make card taller"
                  title="Taller"
                >
                  <ChevronsUpDown size={CARD_CHROME_ICON_SIZE_PX} />
                </button>
              </div>
            )}
            {isMovable &&
              onMoveTo !== undefined &&
              moveTargets !== undefined && (
                // "Move to section" menu — edit-mode only. Cross-section
                // relocation is a button, not a drag (dnd-kit can't move a
                // sortable item between separate SortableContexts via the
                // keyboard, so a menu is the accessible, testable path). The
                // menu is positioned `top-full` to drop inside the card body
                // region; it stays within the card's min-height so the Card's
                // `overflow-hidden` doesn't clip it.
                <div className="relative">
                  <button
                    type="button"
                    onClick={(): void =>
                      setIsMoveMenuOpen((previous) => !previous)
                    }
                    aria-haspopup="menu"
                    aria-expanded={isMoveMenuOpen}
                    aria-label="Move card to another section"
                    title="Move to section"
                    className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <FolderInput size={CARD_CHROME_ICON_SIZE_PX} />
                  </button>
                  {isMoveMenuOpen && (
                    <div
                      role="menu"
                      className="absolute top-full right-0 z-20 mt-1 min-w-36 rounded border border-border bg-popover p-1 shadow-md"
                    >
                      {moveTargets.map((target) => (
                        <button
                          key={target.id}
                          type="button"
                          role="menuitem"
                          onClick={(): void => {
                            onMoveTo(target.id)
                            setIsMoveMenuOpen(false)
                          }}
                          className="block w-full truncate rounded px-2 py-1 text-left text-foreground text-xs hover:bg-muted"
                        >
                          {target.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            {isDraggable && (
              <button
                type="button"
                {...dragHandleProps.attributes}
                {...dragHandleProps.listeners}
                className="shrink-0 cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
                aria-label="Drag to reorder card"
                title="Drag to reorder"
              >
                <GripVertical size={CARD_CHROME_ICON_SIZE_PX} />
              </button>
            )}
            {isCollapsible && (
              <button
                type="button"
                onClick={(): void => onCollapsedChange(!collapsed)}
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-expanded={!collapsed}
                aria-label={collapsed ? 'Expand card' : 'Collapse card'}
              >
                {collapsed ? (
                  <ChevronRight size={CARD_CHROME_ICON_SIZE_PX} />
                ) : (
                  <ChevronDown size={CARD_CHROME_ICON_SIZE_PX} />
                )}
              </button>
            )}
            {isHideable && (
              <button
                type="button"
                onClick={onHide}
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Hide card"
                title="Hide card"
              >
                <X size={CARD_CHROME_ICON_SIZE_PX} />
              </button>
            )}
            {/* Remove — edit-mode only (it's one-way: no restore pill, unlike
                hide). `destructive` hover marks it as the deletion action. */}
            {isRemovable && isEditMode && (
              <button
                type="button"
                onClick={onRemove}
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                aria-label="Remove card"
                title="Remove card from page"
              >
                <Trash2 size={CARD_CHROME_ICON_SIZE_PX} />
              </button>
            )}
          </div>
        )}
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <CardTitle>{title}</CardTitle>
              {subtitle !== undefined && (
                <CardDescription className="mt-0.5">{subtitle}</CardDescription>
              )}
            </div>
            {actions !== undefined && actions !== null && (
              <div className="flex shrink-0 items-start">{actions}</div>
            )}
          </div>
        </CardHeader>
        {/* Body renders only when not collapsed. Wrapped in a
            flex-1 + overflow-y-auto + min-h-0 container so the card's
            max-height constraint clips the body region (not the
            chrome): long-content cards (Memory, tables) get an
            internal scroll instead of sprawling the page. The
            `min-h-0` is required for the flex child to honor
            overflow — without it, flex items default to their
            content size and overflow leaks out. */}
        {!collapsed && (
          <div className="@container/card -mx-4 mt-2 -mb-4 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4">
            {children}
          </div>
        )}
      </Card>
    </div>
  )
}
