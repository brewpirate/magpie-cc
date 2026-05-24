import type { Database } from 'bun:sqlite'
import { z } from 'zod'
import { tokenUsageDateClause, type Range } from '../daybucket'

const RawCacheRowSchema = z.object({
  input: z.number().nullable(),
  cache_read: z.number().nullable(),
  cache_create: z.number().nullable(),
})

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

function billableTokens(row: RawCacheRow): number {
  return (row.input ?? 0) + (row.cache_read ?? 0) + (row.cache_create ?? 0)
}

function hitRate(row: RawCacheRow, billable: number): number {
  if (billable === 0) return 0
  return (row.cache_read ?? 0) / billable
}

/**
 * Cache efficiency: aggregate hit rate over `range` plus a daily series.
 * Zero billable tokens yield `hit_rate: 0` (never NaN/Infinity).
 */
export function getCacheMetrics(
  db: Database,
  range: Range,
): CacheMetricsResult {
  const dateClause = tokenUsageDateClause(range)

  const totals = RawCacheRowSchema.parse(
    db
      .prepare(
        `SELECT SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${dateClause}`,
      )
      .get(),
  )
  const billable = billableTokens(totals)

  const dailyRows = z
    .array(RawDailyCacheRowSchema)
    .parse(
      db
        .prepare(
          `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${dateClause} GROUP BY date ORDER BY date`,
        )
        .all(),
    )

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
