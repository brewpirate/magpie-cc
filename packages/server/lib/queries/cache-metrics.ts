import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { type Range, tokenUsageOffsetDays } from '../daybucket'

const RawCacheRowSchema = z.object({
  input: z.number().nullable(),
  cache_read: z.number().nullable(),
  cache_create: z.number().nullable(),
})

/**
 * Per-day variant of the raw cache aggregate — the same three token columns
 * plus the local-date bucket they were grouped by, feeding the daily trend
 * series rather than the single overall summary row.
 */
const RawDailyCacheRowSchema = RawCacheRowSchema.extend({
  date: z.string(),
})

/**
 * Minimum billable tokens for a day to count as a real sample. Below this the
 * hit-rate is statistically thin (noise), so callers flag `low_sample` or skip
 * regression alerts. Shared with the cache-regression classifier.
 */
export const LOW_SAMPLE_BILLABLE_THRESHOLD = 10_000

/**
 * One row in the daily cache hit-rate trend. `billable_tokens` is the
 * denominator used to compute `hit_rate` so callers can detect noise from
 * low-sample days without recomputing it.
 */
export interface CacheMetricsDailyRow {
  date: string
  hit_rate: number
  billable_tokens: number
}

/**
 * Top-level cache efficiency summary. `low_sample` warns the dashboard not
 * to over-react when the day's billable token count is below the noise
 * threshold — the headline `hit_rate` is still numerically valid but
 * statistically thin.
 */
export interface CacheMetricsResult {
  hit_rate: number
  low_sample: boolean
  billable_tokens: number
  daily: CacheMetricsDailyRow[]
}

type RawCacheRow = z.infer<typeof RawCacheRowSchema>

/**
 * Billable token denominator for a cache row: input + cache_read +
 * cache_create. Each null column counts as zero so a partially-populated row
 * still yields a usable denominator rather than NaN.
 */
function billableTokens(row: RawCacheRow): number {
  return (row.input ?? 0) + (row.cache_read ?? 0) + (row.cache_create ?? 0)
}

/**
 * Cache hit rate = cache_read / billable. Pre-computed `billable` is passed in
 * so the caller (which already needs it for the low-sample check) doesn't
 * recompute it. Guards divide-by-zero to 0 rather than NaN.
 */
function hitRate(row: RawCacheRow, billable: number): number {
  if (billable === 0) return 0
  return (row.cache_read ?? 0) / billable
}

/**
 * Cache efficiency: aggregate hit rate over `range` plus a daily series.
 * Zero billable tokens yield `hit_rate: 0` (never NaN/Infinity).
 */
export function getCacheMetrics(
  db: SqliteAdapter,
  range: Range,
): CacheMetricsResult {
  const offsetDays = tokenUsageOffsetDays(range)

  const sumCacheTotals = defineQuery({
    db,
    params: z.object({ offset_days: z.number().int() }),
    result: RawCacheRowSchema,
    sql: `SELECT SUM(input_tokens) AS input,
                 SUM(cache_read_tokens) AS cache_read,
                 SUM(cache_create_tokens) AS cache_create
          FROM token_usage
          WHERE date >= DATE('now', '-' || $offset_days || ' days', 'localtime')`,
  })
  const sumCacheDaily = defineQuery({
    db,
    params: z.object({ offset_days: z.number().int() }),
    result: RawDailyCacheRowSchema,
    sql: `SELECT date,
                 SUM(input_tokens) AS input,
                 SUM(cache_read_tokens) AS cache_read,
                 SUM(cache_create_tokens) AS cache_create
          FROM token_usage
          WHERE date >= DATE('now', '-' || $offset_days || ' days', 'localtime')
          GROUP BY date
          ORDER BY date`,
  })

  const totals = sumCacheTotals.one({ offset_days: offsetDays }) ?? {
    input: 0,
    cache_read: 0,
    cache_create: 0,
  }
  const billable = billableTokens(totals)

  const dailyRows = sumCacheDaily.all({ offset_days: offsetDays })

  const daily: CacheMetricsDailyRow[] = dailyRows.map((dailyRow) => {
    const dailyBillable = billableTokens(dailyRow)
    return {
      date: dailyRow.date,
      hit_rate: hitRate(dailyRow, dailyBillable),
      billable_tokens: dailyBillable,
    }
  })

  return {
    hit_rate: hitRate(totals, billable),
    low_sample: billable < LOW_SAMPLE_BILLABLE_THRESHOLD,
    billable_tokens: billable,
    daily,
  }
}
