/**
 * Parses the subset of cron grammar supported by the scheduler:
 * `M H * * DOW` where M is 0–59, H is 0–23, and DOW is a single digit or
 * comma-separated list (0 = Sunday … 6 = Saturday). The day-of-month and
 * month fields must be literal `*`.
 */
const CRON_RE = /^(\d+)\s+(\d+)\s+\*\s+\*\s+([\d,]+)$/

/**
 * Parses a cron expression into its numeric components. Returns `null` if the
 * expression does not match the supported `M H * * DOW` grammar or contains
 * out-of-range values.
 *
 * @param cron - Cron expression string, e.g. `'30 9 * * 1,2,3,4,5'`
 */
export function parseCron(
  cron: string,
): { minute: number; hour: number; dows: number[] } | null {
  const match = CRON_RE.exec(cron.trim())
  if (!match) return null
  const minuteStr = match[1]
  const hourStr = match[2]
  const dayOfWeekField = match[3]
  if (
    minuteStr === undefined ||
    hourStr === undefined ||
    dayOfWeekField === undefined
  )
    return null
  const minute = parseInt(minuteStr, 10)
  const hour = parseInt(hourStr, 10)
  const daysOfWeek = dayOfWeekField.split(',').map(Number)
  if (minute > 59 || hour > 23 || daysOfWeek.some((dayOfWeek) => dayOfWeek > 6))
    return null
  return { minute, hour, dows: daysOfWeek }
}

/**
 * Forward-search horizon for {@link nextFireAt} — 8 days expressed as
 * minutes (8 × 24 × 60). 8 covers any weekly schedule across a single
 * DST transition or month boundary; beyond that the cron is either
 * unreachable in normal cadence or malformed. Kept as a literal product
 * so the 8-day intent is visible at the read site rather than buried in
 * an opaque 11520.
 */
const SEARCH_MINUTES = 8 * 24 * 60

/**
 * Computes the next fire time for a cron expression by scanning forward
 * minute-by-minute up to 8 days ahead. Returns `null` if the expression is
 * invalid or no matching time is found within the search window.
 *
 * @param cron - Cron expression, e.g. `'0 9 * * 1,2,3,4,5'`
 * @param from - Search start time, defaults to now
 */
export function nextFireAt(cron: string, from: Date = new Date()): Date | null {
  const parsed = parseCron(cron)
  if (!parsed) return null
  const { minute, hour, dows: daysOfWeek } = parsed

  const candidate = new Date(from)
  candidate.setSeconds(0, 0)
  candidate.setMinutes(candidate.getMinutes() + 1)

  for (let i = 0; i < SEARCH_MINUTES; i++) {
    if (
      daysOfWeek.includes(candidate.getDay()) &&
      candidate.getHours() === hour &&
      candidate.getMinutes() === minute
    ) {
      return candidate
    }
    candidate.setMinutes(candidate.getMinutes() + 1)
  }
  return null
}
