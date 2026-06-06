import type { MagpieCardMoveTarget } from '@/components/magpie/MagpieCard'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'

/**
 * One section on a multi-section route (e.g. `/sessions/$id`, `/projects/$hash`)
 * that participates in cross-section card moves: its stable `key` (the opaque
 * move-target id), its visible `label` (shown in a card's "Move to section"
 * menu — so it MUST match the section's on-page header), and the manifest
 * state pair the section's {@link RegistryCardGrid} renders from.
 *
 * A route builds an ordered array of these from its per-section
 * `useManifestState` pairs, then hands each grid its targets + move handler via
 * {@link sectionMoveTargets} and {@link moveCardBetweenSections}. This is the
 * multi-grid analogue of the Main page's single {@link MainSection} store —
 * the entity routes keep separate per-section manifests, so the move has to
 * shuffle an entry across two of them rather than reorder one list.
 */
export interface ManifestSection {
  /** Stable section identifier, used as the move-target id. */
  key: string
  /** Section header text, shown as the destination name in the move menu. */
  label: string
  /** The section's current manifest (the grid's render order). */
  manifest: readonly MagpieCardManifestEntry[]
  /** The section's manifest setter (from `useManifestState`). */
  setManifest: (next: readonly MagpieCardManifestEntry[]) => void
}

/**
 * The destinations a card in `fromKey` may move to: every OTHER section in the
 * list, as `{ id, label }`. The card's own section is excluded — you can't move
 * a card to where it already is. Returns an empty array when there's only one
 * section (the caller then omits the move control entirely).
 */
export function sectionMoveTargets(
  sections: readonly ManifestSection[],
  fromKey: string,
): MagpieCardMoveTarget[] {
  return sections
    .filter((section) => section.key !== fromKey)
    .map((section) => ({ id: section.key, label: section.label }))
}

/**
 * Pure core of a cross-section move: remove `cardId` from `source` and append
 * its entry — full config preserved (span overrides, `hidden`, `collapsed`) —
 * to `target`. Returns the two new manifests. If `cardId` isn't in `source`,
 * both are returned unchanged (a harmless no-op the caller can still apply).
 *
 * Append-to-end matches the Main page's `moveCardBetweenSections`: a relocated
 * card lands last in its new section, where the user can then drag it into
 * place. Kept pure (no setState) so the relocation logic is unit-testable
 * without a render harness.
 */
export function relocateManifestEntry(opts: {
  source: readonly MagpieCardManifestEntry[]
  target: readonly MagpieCardManifestEntry[]
  cardId: string
}): {
  source: readonly MagpieCardManifestEntry[]
  target: readonly MagpieCardManifestEntry[]
} {
  const { source, target, cardId } = opts
  const moved = source.find((manifestEntry) => manifestEntry.id === cardId)
  if (moved === undefined) {
    return { source, target }
  }
  return {
    source: source.filter((manifestEntry) => manifestEntry.id !== cardId),
    target: [...target, moved],
  }
}

/**
 * Performs a cross-section move across two {@link ManifestSection}s' state:
 * looks the source + target sections up by key, computes the relocation via
 * {@link relocateManifestEntry}, and writes both manifests back through their
 * setters. A no-op if either key is unknown, the keys are equal, or the card
 * isn't in the source. This is the `onMoveCard` handler a route hands each
 * grid (`(cardId, targetKey) => moveCardBetweenSections({ … })`).
 */
export function moveCardBetweenSections(opts: {
  sections: readonly ManifestSection[]
  cardId: string
  fromKey: string
  toKey: string
}): void {
  const { sections, cardId, fromKey, toKey } = opts
  // Self-move can't happen via the UI (targets exclude the card's own
  // section), but guard anyway: applying both setters with from === to would
  // duplicate the entry (last write wins on the un-filtered target).
  if (fromKey === toKey) {
    return
  }
  const from = sections.find((section) => section.key === fromKey)
  const to = sections.find((section) => section.key === toKey)
  if (from === undefined || to === undefined) {
    return
  }
  const { source, target } = relocateManifestEntry({
    source: from.manifest,
    target: to.manifest,
    cardId,
  })
  from.setManifest(source)
  to.setManifest(target)
}

/**
 * The cross-section-move grid props for one section: its `moveTargets` (every
 * other section) and an `onMoveCard` bound to relocate a card out of
 * `sectionKey`. A multi-section route spreads
 * `{...sectionMoveProps(sections, key)}` onto each {@link RegistryCardGrid}
 * instead of re-deriving the targets + handler at every section.
 */
export function sectionMoveProps(
  sections: readonly ManifestSection[],
  sectionKey: string,
): {
  moveTargets: MagpieCardMoveTarget[]
  onMoveCard: (cardId: string, targetKey: string) => void
} {
  return {
    moveTargets: sectionMoveTargets(sections, sectionKey),
    onMoveCard: (cardId: string, targetKey: string): void =>
      moveCardBetweenSections({
        sections,
        cardId,
        fromKey: sectionKey,
        toKey: targetKey,
      }),
  }
}
