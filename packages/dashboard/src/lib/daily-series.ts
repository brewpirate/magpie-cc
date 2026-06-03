import { localDayString } from '@magpie/core'
import type { StandardRange } from '@/lib/schemas'

/**
 * Span in days of each preset window. The metrics cards densify their
 * sparklines to this many points so the line always fills the selected window
 * even when the server returns sparse day buckets. Shared by every card that
 * renders a range-length daily sparkline (EditAcceptanceCard, ProductivityCard)
 * so the per-preset spans are defined exactly once.
 */
export const RANGE_DAYS: Record<StandardRange, number> = {
  today: 1,
  '24h': 1,
  '7d': 7,
  '30d': 30,
}

/**
 * Fills a `date → value` map into a continuous, range-length daily series,
 * inserting a zero-valued point for every day the map has no entry. This keeps a
 * sparkline spanning the full selected window — trends stay comparable across
 * cards instead of collapsing gaps and distorting the line on sparse days.
 *
 * The caller owns the map-building (which field to read, whether to filter by
 * metric, etc.); this helper owns only the calendar walk so that the one piece
 * the metrics cards genuinely share — the zero-fill loop, keyed by
 * {@link localDayString} — lives in a single place. The day key comes from
 * `@magpie/core` so it matches the server's day-bucket keys exactly (the server
 * groups rows with the same `localDayString`), keeping the densified series
 * aligned with the buckets it fills.
 *
 * @param valueByDate - Map from a {@link localDayString} key to that day's value.
 * @param days - How many days back from today to emit, inclusive of today.
 */
export function densifyDailySeries(
  valueByDate: ReadonlyMap<string, number>,
  days: number,
): Array<{ date: string; value: number }> {
  const series: Array<{ date: string; value: number }> = []
  const now = new Date()
  for (let dayOffset = days - 1; dayOffset >= 0; dayOffset--) {
    const date = new Date(now)
    date.setDate(now.getDate() - dayOffset)
    const key = localDayString(date)
    series.push({ date: key, value: valueByDate.get(key) ?? 0 })
  }
  return series
}
