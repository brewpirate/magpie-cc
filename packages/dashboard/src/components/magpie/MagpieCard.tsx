import type { DraggableAttributes } from '@dnd-kit/core'
import { ChevronDown, ChevronRight, GripVertical, X } from 'lucide-react'
import type React from 'react'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { cn } from '@/components/ui/utils'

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
  /** Manifest override of the card's column footprint. */
  defaultColSpan?: MagpieCardProps['defaultColSpan']
  /** Manifest override of the card's row footprint. */
  defaultRowSpan?: MagpieCardProps['defaultRowSpan']
}

/**
 * Width and height a {@link MagpieCard} occupies inside a
 * {@link MagpieCardGrid}. The grid is a 4-column base, so a span of `4`
 * fills the row. Higher values are clamped silently — the lookup tables
 * below only have entries for 1–4.
 */
export type MagpieCardSpan = 1 | 2 | 3 | 4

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
  /** Default column footprint (1–4). Grid honours unless a manifest
   *  entry overrides. */
  defaultColSpan?: MagpieCardSpan
  /** Default row footprint (1–4). Each row is a fixed base height
   *  declared by the surrounding grid. */
  defaultRowSpan?: MagpieCardSpan
  /**
   * Controlled collapsed state. When true, the card's body is not
   * rendered — only the header stays visible. The grid footprint is
   * unchanged (the card still occupies its declared rowSpan ×
   * 240px), so mixed rows keep a clean baseline.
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
const COL_SPAN_CLASS: Record<MagpieCardSpan, string> = {
  1: 'md:col-span-1',
  2: 'md:col-span-2',
  3: 'md:col-span-3',
  4: 'md:col-span-4',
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
}

/**
 * Per-rowSpan minimum-height class applied to the EXPANDED card
 * wrapper. The base row height of 240px (the layout's "1 row tall"
 * unit) is encoded here rather than on the grid's `grid-auto-rows`
 * so that COLLAPSED cards can shrink below it — the wrapper drops
 * the min-height when `collapsed: true`, and the grid's row tracks
 * size from content (`grid-auto-rows: auto` is the implicit default
 * in {@link MagpieCardGrid}).
 *
 * Values are Tailwind standard-scale spacing multiples (each unit =
 * `--spacing` = 0.25rem = 4px at the default scale). The mapping
 * bakes in the inter-row gap (`gap-4` = 16px) so multi-row spans
 * land exactly on `rowSpan × 240 + (rowSpan - 1) × 16`:
 *
 * - rowSpan 1: 240px = 60 × 4px → `md:min-h-60`
 * - rowSpan 2: 496px = 124 × 4px → `md:min-h-124`
 * - rowSpan 3: 752px = 188 × 4px → `md:min-h-188`
 * - rowSpan 4: 1008px = 252 × 4px → `md:min-h-252`
 *
 * Tailwind JIT requires literal classnames, hence the static table.
 * The `md:` prefix scopes the constraint to viewports `≥ md` —
 * mobile (`< md`) is single-column and content-sized, no forced
 * 240px per card.
 */
const EXPANDED_MIN_HEIGHT_CLASS: Record<MagpieCardSpan, string> = {
  1: 'md:min-h-60',
  2: 'md:min-h-124',
  3: 'md:min-h-188',
  4: 'md:min-h-252',
}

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
  defaultColSpan = 1,
  defaultRowSpan = 1,
  collapsed = false,
  onCollapsedChange,
  onHide,
  setNodeRef,
  wrapperStyle,
  dragHandleProps,
  isDragging = false,
  children,
}: MagpieCardProps): React.ReactElement {
  // Whether the chevron and hide button render is a function of
  // whether the callbacks are supplied — a card with neither
  // callback emits no chrome controls and looks like a plain
  // header/body panel. The drag-handle button follows the same
  // shape: it renders when its props bag is supplied, otherwise the
  // card sits in fixed grid position.
  const isCollapsible = onCollapsedChange !== undefined
  const isHideable = onHide !== undefined
  const isDraggable = dragHandleProps !== undefined

  return (
    <div
      id={`card-${id}`}
      data-magpie-card-id={id}
      ref={setNodeRef}
      style={wrapperStyle}
      className={cn(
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
        // Min-height enforces the "1 row tall" baseline ONLY when
        // expanded. Collapsing drops the constraint so a row of
        // entirely-collapsed cards shrinks to header height. The
        // `md:` scoping keeps mobile (single-column) layouts
        // content-sized — operators on narrow screens shouldn't pay
        // a forced 240px per card.
        !collapsed && EXPANDED_MIN_HEIGHT_CLASS[defaultRowSpan],
        // Mid-drag the card follows the pointer (transform is set
        // via wrapperStyle); we dim it so the drop target is
        // visually distinguishable from where the source was.
        isDragging && 'opacity-50',
      )}
    >
      <Card className={cn('group', collapsed ? '' : 'h-full')}>
        <CardHeader>
          {/*
            Header layout has two arrangements driven by colSpan.

            Wide cards (colSpan >= 2): single horizontal row
              [grip][chevron][title+subtitle] ··· [actions][hide-X]

            Narrow cards (colSpan === 1): two stacked rows
              row 1: [grip][chevron][title+subtitle] ··· [hide-X]
              row 2: [actions, right-aligned]

            Reason: at col-span-1 widths (~275px on a 4-col grid in
            the dashboard's main content area) a 3xl `actions` block
            on the right competes with the title block on the left
            and a 20-char subtitle wraps ugly. Stacking gives the
            title its full width and the headline-number block its
            own row. Mobile (< md) already collapses to single-column
            cards via the grid; this rule scopes to md+ only so
            mobile keeps the same one-row header (full-width title
            blocks at mobile width are not cramped).
          */}
          <div
            className={cn(
              'flex items-start justify-between gap-3',
              defaultColSpan === 1 && 'md:flex-col md:items-stretch',
            )}
          >
            <div className="flex min-w-0 items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                {isDraggable && (
                  <button
                    type="button"
                    {...dragHandleProps.attributes}
                    {...dragHandleProps.listeners}
                    className="mt-0.5 -ml-1 shrink-0 cursor-grab touch-none rounded p-0.5 text-muted-foreground opacity-0 transition-opacity duration-150 hover:bg-muted hover:text-foreground focus-visible:opacity-100 active:cursor-grabbing group-focus-within:opacity-100 group-hover:opacity-100"
                    aria-label="Drag to reorder card"
                    title="Drag to reorder"
                  >
                    <GripVertical size={14} />
                  </button>
                )}
                {isCollapsible && (
                  <button
                    type="button"
                    onClick={(): void => onCollapsedChange(!collapsed)}
                    className={cn(
                      'mt-0.5 shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity duration-150 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100',
                      // Pull-left only when the drag handle isn't
                      // taking the left-most slot — otherwise the
                      // chevron would sit under the handle.
                      !isDraggable && '-ml-1',
                    )}
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? 'Expand card' : 'Collapse card'}
                  >
                    {collapsed ? (
                      <ChevronRight size={14} />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <CardTitle>{title}</CardTitle>
                  {subtitle !== undefined && (
                    <CardDescription className="mt-0.5">
                      {subtitle}
                    </CardDescription>
                  )}
                </div>
              </div>
              {/*
                Hide-X stays in the top row in both layouts. It's
                small (~20px) so it doesn't squeeze the title
                block; pinning it to the top-right keeps the
                "close-this-thing" affordance in the conventional
                spot even when the headline number drops to row 2.
              */}
              {isHideable && (
                <button
                  type="button"
                  onClick={onHide}
                  className="shrink-0 rounded p-1 text-muted-foreground opacity-0 transition-opacity duration-150 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                  aria-label="Hide card"
                  title="Hide card"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {/*
              Actions slot. On wide cards it sits inline to the
              right; on col-span-1 it occupies its own row below
              the title row (right-aligned).
            */}
            {actions !== undefined && actions !== null && (
              <div
                className={cn(
                  'flex shrink-0 items-center',
                  defaultColSpan === 1 ? 'md:justify-end' : 'gap-2',
                )}
              >
                {actions}
              </div>
            )}
          </div>
        </CardHeader>
        {/* Body renders only when not collapsed. Footprint stays the
            same because the outer grid track is still
            `[grid-auto-rows:240px]` × the declared rowSpan; mixed
            rows keep a clean baseline. */}
        {!collapsed && children}
      </Card>
    </div>
  )
}
