import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { type Range, tokenUsageOffsetDays } from '../daybucket'

const TokenUsageDailyRowSchema = z.object({
  date: z.string(),
  model: z.string(),
  source: z.string(),
  input_tokens: z.number().nullable(),
  output_tokens: z.number().nullable(),
  cache_read_tokens: z.number().nullable(),
  cache_create_tokens: z.number().nullable(),
})

const TokenUsageTotalsSchema = z.object({
  input_tokens: z.number().nullable(),
  output_tokens: z.number().nullable(),
  cache_read_tokens: z.number().nullable(),
  cache_create_tokens: z.number().nullable(),
})

/**
 * One row of the daily token-usage breakdown. The grain is
 * `(date, model, source)` — the same primary key the sync writer uses on
 * the underlying `token_usage` table — so callers can render trends
 * without re-grouping.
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
export function getTokenUsage(
  db: SqliteAdapter,
  range: Range,
): TokenUsageResult {
  const offsetDays = tokenUsageOffsetDays(range)

  const sumTokenUsageDaily = defineQuery({
    db,
    params: z.object({ offset_days: z.number().int() }),
    result: TokenUsageDailyRowSchema,
    sql: `SELECT date, model, source,
                 SUM(input_tokens) AS input_tokens,
                 SUM(output_tokens) AS output_tokens,
                 SUM(cache_read_tokens) AS cache_read_tokens,
                 SUM(cache_create_tokens) AS cache_create_tokens
          FROM token_usage
          WHERE date >= DATE('now', '-' || $offset_days || ' days', 'localtime')
          GROUP BY date, model, source
          ORDER BY date DESC, model`,
  })
  const sumTokenUsageTotals = defineQuery({
    db,
    params: z.object({ offset_days: z.number().int() }),
    result: TokenUsageTotalsSchema,
    sql: `SELECT SUM(input_tokens) AS input_tokens,
                 SUM(output_tokens) AS output_tokens,
                 SUM(cache_read_tokens) AS cache_read_tokens,
                 SUM(cache_create_tokens) AS cache_create_tokens
          FROM token_usage
          WHERE date >= DATE('now', '-' || $offset_days || ' days', 'localtime')`,
  })

  const dailyRaw = sumTokenUsageDaily.all({ offset_days: offsetDays })
  // GROUP BY guarantees every group has rows so the SUMs are non-null in
  // practice — coerce to match the exported TokenUsageDailyRow contract.
  const daily: TokenUsageDailyRow[] = dailyRaw.map((row) => ({
    date: row.date,
    model: row.model,
    source: row.source,
    input_tokens: row.input_tokens ?? 0,
    output_tokens: row.output_tokens ?? 0,
    cache_read_tokens: row.cache_read_tokens ?? 0,
    cache_create_tokens: row.cache_create_tokens ?? 0,
  }))

  const totals: TokenUsageTotals = sumTokenUsageTotals.one({
    offset_days: offsetDays,
  }) ?? {
    input_tokens: null,
    output_tokens: null,
    cache_read_tokens: null,
    cache_create_tokens: null,
  }

  return { totals, daily }
}
