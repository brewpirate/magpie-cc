import type React from 'react'
import {
  MagpieCardGrid,
  type MagpieCardManifestEntry,
} from '@/components/magpie/MagpieCardGrid'
import { CARD_REGISTRY } from '@/lib/card-registry'

/**
 * Builds the grid's child card elements straight from a manifest, looking each
 * entry's id up in {@link CARD_REGISTRY}. One element per manifest entry, in
 * manifest order; entries whose id isn't a registry key are skipped (a stale
 * stored layout shouldn't crash the page).
 *
 * Extracted as a pure function so the manifest→children mapping — the only real
 * logic in {@link RegistryCardGrid} — is unit-testable without a render harness
 * (creating an element is `createElement`, NOT invocation: the card's hooks
 * never run here). The `id` AND `key` are both the manifest entry's id: the
 * grid addresses children by `props.id` (see {@link MagpieCardGrid}), and React
 * needs a stable key on each array child.
 *
 * Because every child is built one-per-entry, the set of child ids is exactly
 * the manifest's id set — so the grid's `buildEffectiveManifest` synthesizes no
 * extra entries and the effective manifest equals the manifest verbatim. The
 * grid's render pipeline (order, hide/restore, resize, drag) is then identical
 * to what a hand-authored `<MagpieCardGrid>` produces.
 */
export function buildRegistryCardChildren(
  manifest: readonly MagpieCardManifestEntry[],
): React.ReactElement<{ id: string }>[] {
  // Typed as `ReactElement<{ id: string }>` (not bare `ReactElement`, whose
  // `props` is `unknown`): every element is built with a string `id`, which is
  // the prop the grid addresses children by — so callers (and tests) can read
  // `element.props.id` without a cast.
  const children: React.ReactElement<{ id: string }>[] = []
  for (const entry of manifest) {
    const definition = CARD_REGISTRY[entry.id]
    if (definition === undefined) {
      // Unknown card key (e.g. a registry entry removed after a layout was
      // persisted). Skip it rather than render a broken card.
      continue
    }
    const CardComponentForEntry = definition.component
    children.push(<CardComponentForEntry id={entry.id} key={entry.id} />)
  }
  return children
}

/**
 * Props for {@link RegistryCardGrid}. A registry-relevant subset of
 * `MagpieCardGridProps`: there are no `children` (they're built from the
 * manifest), and no `moveTargets` / `onMoveCard` (cross-section move is a
 * Main-page concern, not a single-grid one).
 */
export interface RegistryCardGridProps {
  /** The flat layout this grid renders, in render order. */
  manifest: readonly MagpieCardManifestEntry[]
  /** Receives the next manifest after any chrome mutation (resize / hide /
   *  restore / collapse / reorder). Omit for a read-only grid. */
  onManifestChange?: (next: readonly MagpieCardManifestEntry[]) => void
  /** Pins every card's chrome visible and enables resize, mirroring the page's
   *  "Edit layout" toggle. */
  isEditMode?: boolean
  /** Whether intra-grid drag-to-reorder is enabled. */
  draggable?: boolean
}

/**
 * A {@link MagpieCardGrid} whose children come from {@link CARD_REGISTRY} via a
 * manifest, rather than being hand-placed in JSX. This is the grid a
 * registry-composed page (e.g. `/p`, the Scratchpad) renders into: the manifest
 * is the source of truth for which cards exist and in what order, and the
 * add-card picker mutates that manifest.
 *
 * Deliberately a thin wrapper — it builds children and delegates EVERYTHING
 * else (layout, chrome, drag, hide/restore) to the existing, untouched
 * `MagpieCardGrid`. No grid internals are duplicated or forked, so the 9 routes
 * that use `MagpieCardGrid` directly are unaffected.
 *
 * `stretch` is intentionally NOT exposed: a free-compose page has no guarantee
 * its rows are filled, and proportional stretch (a) balloons a lone card to
 * full width and (b) doesn't model `rowSpan > 1`. Cards render at their
 * declared/overridden colSpan in manifest order.
 */
export function RegistryCardGrid(
  props: RegistryCardGridProps,
): React.ReactElement {
  const { manifest, onManifestChange, isEditMode, draggable } = props
  return (
    <MagpieCardGrid
      manifest={manifest}
      onManifestChange={onManifestChange}
      isEditMode={isEditMode}
      draggable={draggable}
    >
      {buildRegistryCardChildren(manifest)}
    </MagpieCardGrid>
  )
}
