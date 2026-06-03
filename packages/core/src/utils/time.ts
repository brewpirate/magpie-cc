/**
 * Returns the current time as an ISO 8601 datetime string (UTC, `Z` suffix,
 * millisecond precision). The canonical source of "now" for any field typed
 * as `z.iso.datetime()` — `new Date().toISOString()` is the underlying call,
 * but going through this helper is preferred for three reasons:
 *
 * 1. **Greppability.** A single named function is easier to find than 70+
 *    occurrences of the same builtin call.
 * 2. **Single point of override.** Tests that want a frozen clock or a
 *    deterministic timestamp can mock this module instead of patching
 *    every call site (see `mock.module('@magpie/core/...', ...)` precedent
 *    in `imports-and-modules.md`).
 * 3. **Future-proofing.** If we ever switch to a wider timestamp format
 *    (microsecond precision, monotonic clocks, etc.) the swap is one
 *    file rather than 70+.
 *
 * Format example: `2026-05-25T19:30:42.123Z`. Matches the regex
 * `z.iso.datetime()` enforces.
 */
export function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Format a Date as `YYYY-MM-DD` (ISO 8601 day) in the host's local timezone.
 * Mirrors SQLite's `DATE(col, 'localtime')` output so JS-side day cutoffs and
 * day-bucket keys compare correctly against `DATE(col, 'localtime')` clauses
 * without timezone drift.
 *
 * Manual construction rather than `toLocaleDateString('en-CA')` — the locale
 * trick produces the same output but couples the format to ICU locale data. A
 * future change to `en-US` would silently return `1/15/2024` instead of
 * `2024-01-15`, breaking lexicographic comparisons without any obvious symptom.
 *
 * Lives in `@magpie/core` because both the server (retention/day cutoffs in
 * `date-range-filter.ts`) and the dashboard (sparkline day buckets in
 * `daily-series.ts`) need the exact same local-day key — it is a cross-boundary
 * utility, so it is defined once here rather than re-implemented per package.
 */
export function localDayString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
