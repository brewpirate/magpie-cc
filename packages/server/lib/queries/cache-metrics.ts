import type { Database } from 'bun:sqlite'
import type { Range } from '../daybucket'

const LOW_SAMPLE_BILLABLE_THRESHOLD = 10_000

export interface CacheMetricsDailyRow {
  date: string
  hit_rate: number
  billable_tokens: number
}

export interface CacheMetricsResult {
  hit_rate: number
  low_sample: boolean
  billable_tokens: number
  daily: CacheMetricsDailyRow[]
}

interface RawCacheRow {
  input: number | null
  cache_read: number | null
  cache_create: number | null
}

interface RawDailyCacheRow extends RawCacheRow {
  date: string
}

/**
 * `token_usage` stores `date` as a TEXT day stamp (not a timestamp), so we
 * compare the column directly against `DATE('now', ...)` rather than wrapping
 * it in `DATE(col, 'localtime')` like a timestamp filter would.
 */
function tokenUsageDateClause(range: Range): string {
  switch (range) {
    case 'today':
      return "date = DATE('now', 'localtime')"
    case '7d':
      return "date >= DATE('now', '-6 days', 'localtime')"
    case '30d':
      return "date >= DATE('now', '-29 days', 'localtime')"
  }
}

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

  const totals = db
    .prepare(
      `SELECT SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${dateClause}`,
    )
    .get() as RawCacheRow
  const billable = billableTokens(totals)

  const dailyRows = db
    .prepare(
      `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${dateClause} GROUP BY date ORDER BY date`,
    )
    .all() as RawDailyCacheRow[]

  const daily: CacheMetricsDailyRow[] = dailyRows.map((d) => {
    const dailyBillable = billableTokens(d)
    return {
      date: d.date,
      hit_rate: hitRate(d, dailyBillable),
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
