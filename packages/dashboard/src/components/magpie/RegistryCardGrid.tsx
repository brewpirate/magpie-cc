import type React from 'react'
import type { MagpieCardMoveTarget } from '@/components/magpie/MagpieCard'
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
 * Fills in each manifest entry's `rowSpan` from its {@link CARD_REGISTRY}
 * default when the entry doesn't already carry one. The route default
 * manifests list ids only (no spans), so without this the grid's
 * height-resize would treat an un-sized card as `IMPLICIT_DEFAULT_ROWSPAN`
 * rather than its real rendered height — and clicking "shorter"/"taller" once
 * would snap the card to that fallback instead of stepping ±1 from where it
 * visibly sits. Seeding from the registry (the same value the card's own
 * `defaultRowSpan` mirrors) makes the resize basis the rendered height, so the
 * first step is clean.
 *
 * Only `rowSpan` is seeded — deliberately NOT `colSpan`. An explicit `colSpan`
 * is the "locked" signal that disables {@link MagpieCardGrid}'s proportional
 * column stretch; the row axis has no stretch, so seeding `rowSpan` is
 * side-effect-free.
 */
function seedRowSpansFromRegistry(
  manifest: readonly MagpieCardManifestEntry[],
): MagpieCardManifestEntry[] {
  return manifest.map((manifestEntry) => {
    if (manifestEntry.rowSpan !== undefined) return manifestEntry
    const definition = CARD_REGISTRY[manifestEntry.id]
    if (definition === undefined) return manifestEntry
    return { ...manifestEntry, rowSpan: definition.defaultRowSpan }
  })
}

/**
 * Props for {@link RegistryCardGrid}. A registry-relevant subset of
 * `MagpieCardGridProps`: there are no `children` (they're built from the
 * manifest). `moveTargets` / `onMoveCard` are forwarded so a multi-section
 * route (`/sessions/$id`, `/projects/$hash`) can let cards move between its
 * sections; a single-grid page omits them and the move control disappears.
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
  /** Destinations offered by each card's "Move to section" menu — every
   *  OTHER section on the page. Omit (or pass empty) on a single-section page
   *  to suppress the move control. Wired together with {@link onMoveCard}. */
  moveTargets?: readonly MagpieCardMoveTarget[]
  /** Invoked when a card's move menu picks a destination: receives the card id
   *  and the chosen target section's id. The page performs the relocation
   *  (see `lib/section-move.ts`). Wired together with {@link moveTargets}. */
  onMoveCard?: (cardId: string, targetId: string) => void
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
  const { moveTargets, onMoveCard } = props
  // Seed each id-only entry's rowSpan from the registry so the grid's
  // height-resize starts from the card's real rendered height (not the
  // IMPLICIT fallback). Rows only — colSpan stays unseeded to preserve stretch.
  const seededManifest = seedRowSpansFromRegistry(manifest)
  return (
    <MagpieCardGrid
      manifest={seededManifest}
      onManifestChange={onManifestChange}
      isEditMode={isEditMode}
      draggable={draggable}
      moveTargets={moveTargets}
      onMoveCard={onMoveCard}
    >
      {buildRegistryCardChildren(seededManifest)}
    </MagpieCardGrid>
  )
}
