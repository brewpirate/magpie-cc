import { useCallback, useRef, useState } from 'react'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'

/**
 * Prefix every {@link useManifestState} localStorage key with this
 * namespace so the dashboard's persisted card-layouts can't collide
 * with other consumers of `localStorage`. Pattern mirrors the
 * pre-existing `cc:session-card::*` namespace used elsewhere in the
 * dashboard for per-session card preferences.
 *
 * **`-v2` is the #338 12-column migration boundary.** The original
 * `cc:magpie-grid:` manifests stored column spans on the old 4-column
 * scale; on the widened 12-column grid those values would render every
 * card at a quarter of its intended width. Bumping the prefix orphans
 * the v1 manifests so every grid starts fresh from the rescaled
 * defaults. This is deliberately a hard reset rather than a scale-on-
 * read migration: scaling an old manifest would have to write the
 * scaled spans back as *explicit* `colSpan`s, and an explicit `colSpan`
 * is exactly the "locked" signal that tells {@link MagpieCardGrid}'s
 * proportional row-stretch NOT to fill that row — so a migrated layout
 * would be full of gaps the operator never chose. A clean reset leaves
 * every card a stretch "hint", which is the intended fresh-12-col look.
 * The only cost is re-applying any manual drag/hide tweaks once (these
 * are localStorage-only; nothing server-side is lost).
 *
 * **`-v3` is the half-row-height migration boundary.** The row unit was
 * halved from 240px to 120px (so cards size in finer steps), and every
 * card's `defaultRowSpan` doubled to keep its height the same. A `-v2`
 * manifest stored `rowSpan` values on the old 240px scale; read on the
 * 120px grid they'd render every card at half its intended height. Same
 * reasoning as the v2 bump: a hard reset (orphan the v2 manifests) is
 * cleaner than a scale-on-read that would write back explicit, layout-
 * locking spans. The one-time cost is re-applying manual layout tweaks.
 */
const STORAGE_KEY_PREFIX = 'cc:magpie-grid-v3:'

/**
 * Options for {@link useManifestState}. `storageKey` is the per-route
 * suffix appended to {@link STORAGE_KEY_PREFIX}; `defaultManifest` is
 * the initial layout used when nothing is stored yet AND as the
 * fallback for any manifest entry the stored copy is missing (so
 * adding a new card to the JSX doesn't require wiping localStorage).
 */
export interface UseManifestStateOpts {
  /** Per-route key; combined with {@link STORAGE_KEY_PREFIX}. */
  storageKey: string
  /** Initial manifest used when localStorage is empty or corrupt. */
  defaultManifest: readonly MagpieCardManifestEntry[]
}

/**
 * Reads the persisted manifest for `storageKey` from localStorage.
 * Returns `null` if nothing is stored, the stored value is not valid
 * JSON, or the parsed shape doesn't match a manifest array. Tolerant
 * by design — a corrupt entry should fall back to defaults, not
 * crash the dashboard.
 */
function readPersistedManifest(
  storageKey: string,
): readonly MagpieCardManifestEntry[] | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PREFIX + storageKey)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    // The shape check is intentionally narrow: each entry must have a
    // string `id`. Optional fields aren't validated — the manifest is
    // self-describing and unknown fields are harmless. Stronger
    // validation can land if a real bug surfaces.
    const isWellFormed = parsed.every(
      (entry): entry is MagpieCardManifestEntry =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { id?: unknown }).id === 'string',
    )
    if (!isWellFormed) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Merges a stored manifest with the component's defaults. Stored
 * entries win for ids both layers know about; default entries the
 * stored manifest doesn't mention are appended unchanged. The merge
 * runs once on mount so the controlled state seeded into React is
 * the merged result, never just the stored value (which would lose
 * the entry shape for newly-added cards).
 */
function mergeWithDefaults(
  stored: readonly MagpieCardManifestEntry[],
  defaults: readonly MagpieCardManifestEntry[],
): MagpieCardManifestEntry[] {
  const storedIds = new Set(stored.map((storedEntry) => storedEntry.id))
  const merged: MagpieCardManifestEntry[] = [...stored]
  for (const defaultEntry of defaults) {
    if (!storedIds.has(defaultEntry.id)) merged.push(defaultEntry)
  }
  return merged
}

/**
 * Writes the manifest to localStorage under `storageKey`. Silently
 * absorbs quota / disabled-storage errors — persistence is best-
 * effort, not load-bearing for rendering.
 */
function writePersistedManifest(
  storageKey: string,
  manifest: readonly MagpieCardManifestEntry[],
): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      STORAGE_KEY_PREFIX + storageKey,
      JSON.stringify(manifest),
    )
  } catch {
    // Disabled / quota-exceeded localStorage shouldn't break the
    // dashboard. The in-memory state stays correct for the session;
    // refresh loses the changes.
  }
}

/**
 * Tuple shape returned by {@link useManifestState}. Mirrors
 * `useState`'s `[value, setValue]` so call sites read naturally.
 */
export type UseManifestStateReturn = readonly [
  readonly MagpieCardManifestEntry[],
  (next: readonly MagpieCardManifestEntry[]) => void,
]

/**
 * Persistent {@link MagpieCardGrid} manifest state, backed by
 * localStorage. The `[manifest, setManifest]` pair is the controlled
 * interface a parent passes to `<MagpieCardGrid manifest=... onManifestChange=.../>`.
 *
 * On mount: read the stored value, merge with `defaultManifest`,
 * seed React state with the merged result.
 * On change: write the new value to localStorage (best-effort).
 *
 * No SSR concerns today — the dashboard is client-only — but the
 * read/write helpers `typeof window === 'undefined'` guard anyway,
 * cheap insurance.
 */
export function useManifestState(
  opts: UseManifestStateOpts,
): UseManifestStateReturn {
  const { storageKey, defaultManifest } = opts
  // We need a stable reference to defaults across renders so the
  // merge-on-mount effect can include them in its dependency array
  // without re-running every render. The caller can pass an inline
  // array; we capture the first one and stick with it.
  const defaultsRef = useRef(defaultManifest)

  const [manifest, setManifestInternal] = useState<
    readonly MagpieCardManifestEntry[]
  >(() => {
    const persisted = readPersistedManifest(storageKey)
    if (persisted === null) return defaultsRef.current
    return mergeWithDefaults(persisted, defaultsRef.current)
  })

  // Single setter that writes through to localStorage. useCallback
  // keeps the function identity stable so consumers passing it to
  // memoised children don't trigger spurious re-renders.
  const setManifest = useCallback(
    (next: readonly MagpieCardManifestEntry[]): void => {
      setManifestInternal(next)
      writePersistedManifest(storageKey, next)
    },
    [storageKey],
  )

  // Cross-tab sync seam: subscribing to `window`'s `storage` event
  // would let the manifest update when another tab writes the same
  // key. Not wired today — the dashboard is single-tab in practice.
  // The hook's `storageKey` is the only handle a future
  // implementation would need; no API change required.

  return [manifest, setManifest] as const
}
