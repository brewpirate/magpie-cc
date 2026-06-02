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
