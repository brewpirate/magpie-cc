import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `token_usage` table. Aggregated daily token counts keyed
 * by `(date, model, source)`. Updated incrementally as sessions are ingested.
 */
export const TokenUsageRowSchema = z.object({
  date: z.string(),
  model: z.string(),
  source: z.string(),
  input_tokens: z.number().int().default(0),
  output_tokens: z.number().int().default(0),
  cache_read_tokens: z.number().int().default(0),
  cache_create_tokens: z.number().int().default(0),
})

export type TokenUsageRow = z.infer<typeof TokenUsageRowSchema>

export const TokenUsageRowInsertSchema = createInsertSchema(TokenUsageRowSchema)

export const CREATE_TOKEN_USAGE_DDL = zodToSqliteDDL({
  table: 'token_usage',
  schema: TokenUsageRowSchema,
  primaryKey: ['date', 'model', 'source'],
})
