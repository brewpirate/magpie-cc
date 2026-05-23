/**
 * Coerces an unknown caught value into a string message. The canonical
 * `catch (err) { use err instanceof Error ? err.message : String(err) }`
 * pattern proliferates inline across server routes and dashboard error UIs
 * (40+ sites at the time of extraction); collecting it here means a future
 * change to "include cause", "strip ANSI", or "redact paths" needs one edit
 * instead of forty.
 *
 * Returns `String(err)` for non-`Error` throws (object literals, primitives,
 * `Promise.reject('reason')` — all valid JS at the throw site).
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
