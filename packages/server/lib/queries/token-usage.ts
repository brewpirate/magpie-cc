import type { Database } from 'bun:sqlite'
import type { Range } from '../daybucket'

export interface TokenUsageDailyRow {
  date: string
  model: string
  source: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_create_tokens: number
}

export type TokenUsageTotals = Record<string, number | null>

export interface TokenUsageResult {
  totals: TokenUsageTotals
  daily: TokenUsageDailyRow[]
}

/**
 * `token_usage.date` is already a localtime date stamp from the sync writer,
 * so we compare it directly to `DATE('now', ...)` instead of wrapping it in
 * the timestamp helper from `daybucket`.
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
