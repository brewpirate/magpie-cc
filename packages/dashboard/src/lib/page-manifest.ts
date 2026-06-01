import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { CARD_REGISTRY } from '@/lib/card-registry'

/**
 * Pure helpers for mutating a FLAT {@link MagpieCardManifestEntry} array — the
 * add / remove / membership operations a registry-driven page (e.g. `/p`, the
 * Scratchpad) needs so the add-card picker can compose a layout from
 * {@link CARD_REGISTRY}.
 *
 * These operate on the flat, one-grid manifest shape that
 * {@link useManifestState} persists. They are deliberately NOT section-aware:
 * the Main page's sections-as-data layout (`lib/main-sections.ts`) is a separate
 * elaboration and gets its own section-aware add/remove in a later slice. Every
 * function returns a NEW array (never mutates its input) so React state updates
 * stay referentially honest.
 */

/**
 * True when `cardKey` already has an entry in `manifest`. Drives the add-card
 * picker's checkbox state (checked = present).
 *
 * Caveat (v1, intentional): a card hidden via the grid chrome keeps its entry
 * in the manifest with `hidden: true`, so this still reports it present. The
 * picker therefore shows a hidden card as checked even though it's absent from
 * the live DOM — hide/restore (the HiddenCardsPill) and add/remove (the picker)
 * are two surfaces over the same entry. Acceptable for v1.
 */
export function manifestContainsCard(
  manifest: readonly MagpieCardManifestEntry[],
  cardKey: string,
): boolean {
  return manifest.some((manifestEntry) => manifestEntry.id === cardKey)
}

/**
 * Appends a manifest entry for `cardKey`, seeded from the card's
 * {@link CARD_REGISTRY} default footprint (`colSpan` / `rowSpan` / `minColSpan`,
 * plus `minRowSpan` when the card declares a height floor) so a freshly-added
 * card lands at its intended size rather than a generic 1×1.
 *
 * No-op (returns the input array's contents unchanged in a new array) when the
 * card is already present or `cardKey` isn't a registry key — adding is
 * idempotent and unknown keys can't enter the manifest.
 */
export function addCardToManifest(
  manifest: readonly MagpieCardManifestEntry[],
  cardKey: string,
): MagpieCardManifestEntry[] {
  // Already placed → idempotent no-op. Re-adding must not duplicate the entry
  // (which would mean a duplicate React key + dnd sortable id downstream).
  if (manifestContainsCard(manifest, cardKey)) {
    return [...manifest]
  }
  const definition = CARD_REGISTRY[cardKey]
  // Unknown key → refuse silently. The picker only ever passes real registry
  // keys, but a stale localStorage value or a future caller shouldn't be able
  // to inject an un-renderable id into the manifest.
  if (definition === undefined) {
    return [...manifest]
  }
  const seededEntry: MagpieCardManifestEntry = {
    id: definition.cardKey,
    colSpan: definition.defaultColSpan,
    rowSpan: definition.defaultRowSpan,
    minColSpan: definition.minColSpan,
  }
  // minRowSpan is optional on the registry (defaults to 1) — only seed it when
  // the card declares a real height floor, so the persisted entry stays minimal.
  if (definition.minRowSpan !== undefined) {
    seededEntry.minRowSpan = definition.minRowSpan
  }
  return [...manifest, seededEntry]
}

/**
 * Removes the entry for `cardKey` from `manifest`. No-op (new array, same
 * contents) when the card isn't present, so the picker's "uncheck" is safe to
 * fire unconditionally.
 *
 * This is a true removal, distinct from the grid's `hidden: true` flag: a
 * removed card leaves the manifest entirely (and so the page), whereas a hidden
 * card stays in the manifest to remember its slot for restore.
 */
export function removeCardFromManifest(
  manifest: readonly MagpieCardManifestEntry[],
  cardKey: string,
): MagpieCardManifestEntry[] {
  return manifest.filter((manifestEntry) => manifestEntry.id !== cardKey)
}
