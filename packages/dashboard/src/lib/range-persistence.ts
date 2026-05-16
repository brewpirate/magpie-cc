import { lastRange } from './storage-keys'

/**
 * Cross-page persistence for the dashboard's time-range selector. Each route
 * keeps its own URL search-param so links remain shareable, but absent that
 * param we fall back to whatever range the user last picked — set 30d on
 * /tokens and /, /projects, /activity all open in 30d too.
 *
 * Each route has its own allowed-values list (some accept `all`, some don't);
 * this helper enforces the per-route subset and falls through to the route's
 * default when the saved value isn't accepted there.
 */

/**
 * Returns the last persisted range if it's one of the allowed values for
 * this route, otherwise `null`. Safe in non-browser contexts (returns null).
 */
export function getPersistedRange<T extends string>(
  allowed: readonly T[],
): T | null {
  const stored = lastRange.get()
  if (stored === null) return null
  return (allowed as readonly string[]).includes(stored) ? (stored as T) : null
}

/**
 * Persist the current range so the next route can pick it up. Silently
 * no-ops when localStorage is unavailable.
 */
export function setPersistedRange(value: string): void {
  lastRange.set(value)
}
