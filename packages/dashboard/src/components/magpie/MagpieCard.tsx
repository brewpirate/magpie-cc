import type React from 'react'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { cn } from '@/components/ui/utils'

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
 * override the defaults. The "both API" pattern from #224 — props
 * are the default, manifest is the future drag/hide source-of-truth.
 *
 * `actions` slots into the right side of the header for refresh
 * buttons, filter chips, overflow menus, etc. Collapsed/hidden
 * controls are NOT part of PR 2 — they land in PR 3.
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
  /** Card body. Renders inside a thin border directly below the
   *  header; the body's overflow behaviour is whatever the body
   *  itself declares (PR 2 keeps it simple — no automatic
   *  `overflow-auto`). */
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
 * Card shell with header chrome + body slot + grid-span declaration.
 * Composed inside a {@link MagpieCardGrid} which arranges multiple
 * cards according to their declared spans (and any manifest
 * overrides).
 *
 * On narrow viewports (`< md`) the column span collapses to 1 — every
 * card becomes full-width. This is the simple-responsive contract for
 * PR 2; per-card breakpoint overrides (`responsive: { md: 2, lg: 4 }`)
 * are a follow-up if a real card surfaces the need.
 *
 * Issue #224, PR 2. Companion to {@link MagpieQueryCard} (the
 * lifecycle wrapper from PR 1) — they compose: card chrome on the
 * outside, query lifecycle on the inside, body inside that. See
 * `/dev/magpie-grid` for the demo.
 */
export function MagpieCard({
  id,
  title,
  subtitle,
  actions,
  defaultColSpan = 1,
  defaultRowSpan = 1,
  children,
}: MagpieCardProps): React.ReactElement {
  // The wrapper carries the DOM id (anchor target) and the grid-span
  // classes; the inner <Card/> primitive owns the visual styling
  // (border, padding, fade-in animation). Layering the grid concern
  // outside the visual concern keeps the inner Card swappable.
  return (
    <div
      id={`card-${id}`}
      data-magpie-card-id={id}
      className={cn(
        'col-span-1',
        COL_SPAN_CLASS[defaultColSpan],
        ROW_SPAN_CLASS[defaultRowSpan],
      )}
    >
      <Card className="h-full">
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <CardTitle>{title}</CardTitle>
              {subtitle !== undefined && (
                <CardDescription className="mt-0.5">{subtitle}</CardDescription>
              )}
            </div>
            {actions !== undefined && (
              <div className="flex shrink-0 items-center gap-2">{actions}</div>
            )}
          </div>
        </CardHeader>
        {children}
      </Card>
    </div>
  )
}
