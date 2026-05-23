import { z } from 'zod'

/** Sort dimension for the tokens/sessions endpoint. */
export const TokensSortSchema = z.enum([
  'effective',
  'tokens',
  'cost',
  'started_at',
])
export type TokensSort = z.infer<typeof TokensSortSchema>

// ---- /tokens/timeline ----

/** A single bucketed time-series data point from the timeline endpoint. */
export const TokensTimelinePointSchema = z.object({
  ts: z.string(),
  input: z.number(),
  output: z.number(),
  cache_read: z.number(),
  cache_create: z.number(),
  cost_usd: z.number().nullable(),
})
export type TokensTimelinePoint = z.infer<typeof TokensTimelinePointSchema>

export const TokensTimelineResponseSchema = z.object({
  bucket: z.enum(['hour', 'day']),
  points: z.array(TokensTimelinePointSchema),
  source: z.enum(['otel', 'sessions']),
})
export type TokensTimelineResponse = z.infer<
  typeof TokensTimelineResponseSchema
>

// ---- /tokens/summary ----

/** KPI strip values for the selected window. */
export const TokensSummaryResponseSchema = z.object({
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cache_read_share: z.number().nullable(),
  cost_usd: z.number(),
  peak_burn_rate: z
    .object({
      tok_per_min: z.number(),
      window_minutes: z.number(),
      ts: z.string(),
    })
    .nullable(),
  previous_period: z
    .object({
      total_tokens: z.number(),
      effective_tokens: z.number(),
      cache_read_share: z.number().nullable(),
      cost_usd: z.number(),
    })
    .nullable(),
})
export type TokensSummaryResponse = z.infer<typeof TokensSummaryResponseSchema>

// ---- /tokens/sessions ----

/** A single session row from the tokens/sessions endpoint. */
export const TokensSessionRowSchema = z.object({
  session_id: z.string(),
  title: z.string().nullable(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  started_at: z.iso.datetime().nullable(),
  error_count: z.number().nullable(),
  stop_reason: z.string().nullable(),
  output_tokens: z.number().nullable(),
  cache_read_tokens: z.number().nullable(),
  cache_create_tokens: z.number().nullable(),
  compaction_count: z.number().nullable(),
})
export type TokensSessionRow = z.infer<typeof TokensSessionRowSchema>

export const TokensSessionsResponseSchema = z.object({
  items: z.array(TokensSessionRowSchema),
  total: z.number(),
})
export type TokensSessionsResponse = z.infer<
  typeof TokensSessionsResponseSchema
>

// ---- /tokens/by-model ----

/** Per-model token and cost totals. */
export const TokensByModelRowSchema = z.object({
  model: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  share: z.number(),
  avg_output_density: z.number().nullable(),
})
export type TokensByModelRow = z.infer<typeof TokensByModelRowSchema>

export const TokensByModelResponseSchema = z.object({
  models: z.array(TokensByModelRowSchema),
})
export type TokensByModelResponse = z.infer<typeof TokensByModelResponseSchema>

// ---- /tokens/by-project ----

/** Per-project token and cost totals. */
export const TokensByProjectRowSchema = z.object({
  cwd: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  share: z.number(),
})
export type TokensByProjectRow = z.infer<typeof TokensByProjectRowSchema>

export const TokensByProjectResponseSchema = z.object({
  projects: z.array(TokensByProjectRowSchema),
})
export type TokensByProjectResponse = z.infer<
  typeof TokensByProjectResponseSchema
>

// ---- /tokens/cache-leverage ----

/** Cache hit-rate trend and cache_create spike timestamps. */
export const TokensCacheLeverageResponseSchema = z.object({
  bucket: z.enum(['hour', 'day']),
  points: z.array(
    z.object({
      ts: z.string(),
      hit_rate: z.number().nullable(),
      billable: z.number(),
    }),
  ),
  create_spikes: z.array(
    z.object({ ts: z.string(), cache_create_tokens: z.number() }),
  ),
})
export type TokensCacheLeverageResponse = z.infer<
  typeof TokensCacheLeverageResponseSchema
>

// ---- /tokens/prompt-distribution ----

/** Distribution of per-prompt input sizes from otel_events. */
// ---- /tokens/by-tool ----

/** Per-tool token attribution: call count, total + p50/p95 input tokens. */
export const TokensByToolRowSchema = z.object({
  tool_name: z.string(),
  call_count: z.number(),
  total_input_tokens: z.number(),
  avg_input_tokens: z.number().nullable(),
  p50_input_tokens: z.number().nullable(),
  p95_input_tokens: z.number().nullable(),
})
export type TokensByToolRow = z.infer<typeof TokensByToolRowSchema>

export const TokensByToolResponseSchema = z.object({
  tools: z.array(TokensByToolRowSchema),
})
export type TokensByToolResponse = z.infer<typeof TokensByToolResponseSchema>

// ---- /tokens/prompt-distribution ----

export const TokensPromptDistributionResponseSchema = z.object({
  n: z.number(),
  low_sample: z.boolean(),
  p50: z.number().nullable(),
  p95: z.number().nullable(),
  max: z.number().nullable(),
  histogram: z.array(
    z.object({
      bucket_lo: z.number(),
      bucket_hi: z.number(),
      count: z.number(),
    }),
  ),
})
export type TokensPromptDistributionResponse = z.infer<
  typeof TokensPromptDistributionResponseSchema
>
