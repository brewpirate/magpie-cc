import type { Database } from 'bun:sqlite'
import { tokenUsageDateClause, type Range } from '../daybucket'

/**
 * One row of the daily token-usage breakdown. The grain is `(date, model,
 * source)` — the same primary key the sync writer uses on the underlying
 * `token_usage` table — so callers can render trends without re-grouping.
 */
export interface TokenUsageDailyRow {
  date: string
  model: string
  source: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_create_tokens: number
}

/**
 * Aggregate token counts for a window. Values are `null` when the underlying
 * `SUM()` has no rows to aggregate — SQLite's null-on-empty behaviour is
 * preserved deliberately so the dashboard can distinguish "no data" from
 * "zero usage".
 */
export type TokenUsageTotals = Record<string, number | null>

/**
 * Top-level token usage response: window totals plus a per-(date, model,
 * source) breakdown for the same window.
 */
export interface TokenUsageResult {
  totals: TokenUsageTotals
  daily: TokenUsageDailyRow[]
}

/**
 * Daily token breakdown by model + source over `range`, plus aggregate totals
 * (input/output/cache-read/cache-create) for the same window.
 */
export function getTokenUsage(db: Database, range: Range): TokenUsageResult {
  const dateClause = tokenUsageDateClause(range)

  const daily = db
    .prepare(
      `SELECT date, model, source, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_create_tokens) AS cache_create_tokens FROM token_usage WHERE ${dateClause} GROUP BY date, model, source ORDER BY date DESC, model`,
    )
    .all() as TokenUsageDailyRow[]

  const totals = db
    .prepare(
      `SELECT SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_create_tokens) AS cache_create_tokens FROM token_usage WHERE ${dateClause}`,
    )
    .get() as TokenUsageTotals

  return { totals, daily }
}
