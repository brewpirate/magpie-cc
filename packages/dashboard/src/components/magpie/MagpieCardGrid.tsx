import { Children, cloneElement, isValidElement } from 'react'
import type React from 'react'
import { cn } from '@/components/ui/utils'
import {
  type MagpieCardProps,
  type MagpieCardSpan,
  MagpieCard,
} from './MagpieCard'

/**
 * One entry in a {@link MagpieCardGrid}'s manifest. The `id` matches a
 * child {@link MagpieCard}'s `id`; the optional fields override the
 * card's declared defaults. Entries for unknown ids are silently
 * ignored — manifests can outlast cards, and adding a card to the
 * JSX without updating the manifest should not throw.
 */
export interface MagpieCardManifestEntry {
  /** Matches the {@link MagpieCard.id} prop. */
  id: string
  /** Overrides {@link MagpieCardProps.defaultColSpan}. */
  colSpan?: MagpieCardSpan
  /** Overrides {@link MagpieCardProps.defaultRowSpan}. */
  rowSpan?: MagpieCardSpan
  /** When true, the grid omits the card entirely from the rendered
   *  output. The card's hooks still run if they were called outside
   *  the JSX tree; the grid's job is presentation, not lifecycle. */
  hidden?: boolean
}

/**
 * Props for {@link MagpieCardGrid}. The grid scans its children for
 * {@link MagpieCard} elements, reads their `id` plus declared span,
 * and applies the manifest entry (if any) keyed by id.
 */
export interface MagpieCardGridProps {
  /**
   * Optional layout overrides keyed by card id. Card-declared
   * `defaultColSpan` / `defaultRowSpan` win when no entry exists for
   * a given id; with an entry, the entry's fields override.
   * Hidden cards are omitted from render.
   */
  manifest?: readonly MagpieCardManifestEntry[]
  /**
   * The cards to arrange. Expects {@link MagpieCard} elements — non-
   * MagpieCard children are passed through unmodified so a grid can
   * contain occasional non-card markup (separators, anchors, etc.)
   * without the grid trying to apply spans to them.
   */
  children: React.ReactNode
}

/**
 * Builds a `Map<id, MagpieCardManifestEntry>` from the manifest array
 * once per render. Linear scan because manifests are short (one
 * entry per card on the page); the map shape lets the per-child
 * lookup stay O(1).
 */
function buildManifestIndex(
  manifest: readonly MagpieCardManifestEntry[] | undefined,
): Map<string, MagpieCardManifestEntry> {
  const index = new Map<string, MagpieCardManifestEntry>()
  if (manifest === undefined) return index
  for (const manifestEntry of manifest) {
    index.set(manifestEntry.id, manifestEntry)
  }
  return index
}

/**
 * Grid container that arranges {@link MagpieCard}s into a 4-column
 * CSS grid at `md+` breakpoints and a single column at narrower
 * widths. Per-card spans come from either the card's declared
 * defaults or an optional manifest override.
 *
 * Base row height is fixed at `240px` so a `rowSpan={2}` card is
 * exactly 2 × 240px (+ row gap). Strict order, NOT `grid-auto-flow:
 * dense` — anchor links (`#card-foo`) are load-bearing per #224, and
 * dense flow would move cards between visits if a neighbour got
 * hidden.
 *
 * Manifest precedence: card-declared defaults are the source of
 * truth when no manifest is provided; with a manifest, each entry's
 * fields fully override the card's defaults (mix-and-match —
 * `colSpan` from manifest, `rowSpan` from card — is supported by
 * leaving the override undefined).
 *
 * Issue #224, PR 2.
 */
export function MagpieCardGrid({
  manifest,
  children,
}: MagpieCardGridProps): React.ReactElement {
  const manifestIndex = buildManifestIndex(manifest)

  // Walk the children once, decide per-child whether to omit (hidden)
  // or clone-with-overrides (when manifest entry mutates a span).
  // Non-MagpieCard children pass through unmodified.
  const processedChildren = Children.map(children, (child) => {
    if (!isValidElement(child)) return child
    if (child.type !== MagpieCard) return child

    const cardProps = child.props as MagpieCardProps
    const manifestEntry = manifestIndex.get(cardProps.id)
    if (manifestEntry?.hidden === true) return null

    // No manifest entry → render the card untouched. Avoids a needless
    // clone (which would lose React's reconciliation identity on the
    // child).
    if (manifestEntry === undefined) return child

    // Manifest entry exists. Build the override prop bag, leaving
    // unspecified fields untouched so the card's declared defaults
    // win where the manifest is silent.
    const overrides: Partial<MagpieCardProps> = {}
    if (manifestEntry.colSpan !== undefined) {
      overrides.defaultColSpan = manifestEntry.colSpan
    }
    if (manifestEntry.rowSpan !== undefined) {
      overrides.defaultRowSpan = manifestEntry.rowSpan
    }
    if (Object.keys(overrides).length === 0) return child

    return cloneElement(child, overrides)
  })

  return (
    <div
      className={cn(
        // Single column below `md`; 4-column track at `md+`. The
        // arbitrary value pins the base row height to 240px so
        // `rowSpan` reads "this many base rows tall".
        'grid grid-cols-1 gap-4 md:grid-cols-4',
        '[grid-auto-rows:240px]',
      )}
      data-magpie-card-grid
    >
      {processedChildren}
    </div>
  )
}
