import type { ZodType } from 'zod'

/**
 * Typed, Zod-validated handle to a single `localStorage` key. Returned by
 * {@link createStorageKey}; values flow through `JSON.stringify`/`JSON.parse`
 * so non-string shapes (booleans, enums) round-trip without manual encoding.
 *
 * All methods are SSR-safe (no-op when `window` is undefined) and guard
 * against the storage being unavailable — private-mode browsers, quota
 * exhaustion, or disabled-cookies settings all throw on access and would
 * otherwise crash the page.
 */
export interface StorageKey<T> {
  /** Read and validate the stored value. Returns `null` if absent, unreadable, or it fails schema validation. */
  get: () => T | null
  /** Persist a value. Silently no-ops when storage is unavailable. */
  set: (value: T) => void
  /** Delete the stored value. Silently no-ops when storage is unavailable. */
  remove: () => void
}

/**
 * Options for {@link createStorageKey}. Pairs a localStorage slot name
 * with a Zod schema so corrupted / legacy / cross-version data falls
 * through to the default instead of crashing on read.
 */
export interface CreateStorageKeyOpts<T> {
  /** The `localStorage` key string. Conventional prefix is `cc:` or `cc-`. */
  key: string
  /** Zod schema used to validate values on read. Casts the raw parse into `T`. */
  schema: ZodType<T>
}

/**
 * Build a typed accessor for a `localStorage` key. The schema is the single
 * source of truth for the value's runtime shape — bad data (corrupt JSON,
 * shape drift after a refactor, hostile entries) is rejected with a `null`
 * return rather than thrown.
 *
 * Backwards-compat note: values are written as JSON, but the read path falls
 * back to interpreting the raw string when `JSON.parse` fails. That lets
 * pre-existing entries written as plain strings (e.g. `"Dashboard"` rather
 * than `"\"Dashboard\""`) continue to validate against `z.string()` schemas
 * without forcing a migration step.
 */
export function createStorageKey<T>(
  opts: CreateStorageKeyOpts<T>,
): StorageKey<T> {
  const { key, schema } = opts

  function get(): T | null {
    if (typeof window === 'undefined') return null
    let raw: string | null
    try {
      raw = localStorage.getItem(key)
    } catch {
      return null
    }
    if (raw === null) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = raw
    }
    const result = schema.safeParse(parsed)
    return result.success ? result.data : null
  }

  function set(value: T): void {
    if (typeof window === 'undefined') return
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }

  function remove(): void {
    if (typeof window === 'undefined') return
    try {
      localStorage.removeItem(key)
    } catch {}
  }

  return { get, set, remove }
}
