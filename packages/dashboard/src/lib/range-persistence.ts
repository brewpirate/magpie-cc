/**
 * Cross-page persistence for the dashboard's time-range selector. Each route
 * keeps its own URL search-param so links remain shareable, but absent that
 * param we fall back to whatever range the user last picked — set 30d on
 * /tokens and /, /projects, /activity all open in 30d too.
 *
 * Storage shape is a single string under `LAST_RANGE_KEY`; routes that allow
 * a stricter subset of values (e.g. without `all`) validate against their
 * own list and fall through to their default when the saved value isn't
 * accepted by that route.
 */

const LAST_RANGE_KEY = 'cc:range:last-selected'

/**
 * Returns the last persisted range if it's one of the allowed values for
 * this route, otherwise `null`. Safe in non-browser contexts (returns null).
 */
export function getPersistedRange<T extends string>(
  allowed: readonly T[],
): T | null {
  if (typeof window === 'undefined') return null
  let stored: string | null
  try {
    stored = localStorage.getItem(LAST_RANGE_KEY)
  } catch {
    return null
  }
  if (stored == null) return null
  return (allowed as readonly string[]).includes(stored) ? (stored as T) : null
}

/**
 * Persist the current range so the next route can pick it up. Silently
 * no-ops when localStorage is unavailable.
 */
export function setPersistedRange(value: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LAST_RANGE_KEY, value)
  } catch {}
}
