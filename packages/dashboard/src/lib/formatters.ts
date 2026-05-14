/**
 * Shared formatting helpers for dashboard panel components. Extracted per
 * `broken-windows.md` once `formatShortDate` had landed in three files
 * (`SessionOutcomesCard`, `CacheEfficiencyCard`, `CostByOutcomeCard`).
 */

/**
 * Render an ISO date (YYYY-MM-DD) as "Mon 12" using the user's locale.
 * Appends a midnight time so the `Date` parses in local time rather than
 * UTC — avoids the off-by-one that bites when the user's offset is west
 * of UTC and "2026-05-13" becomes "2026-05-12" after the implicit Z.
 */
export function formatShortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  return date.toLocaleDateString(undefined, { month: 'short', day: '2-digit' })
}
