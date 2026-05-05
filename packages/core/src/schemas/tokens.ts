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
  from: z.string().nullable(),
  to: z.string().nullable(),
  points: z.array(TokensTimelinePointSchema),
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
  started_at: z.string().nullable(),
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
  from: z.string().nullable(),
  to: z.string().nullable(),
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

// ---- /tokens/treemap ----

/** Grouping dimension for the token treemap. */
export const TokensTreemapGroupBySchema = z.enum(['project', 'model', 'tool'])
export type TokensTreemapGroupBy = z.infer<typeof TokensTreemapGroupBySchema>

/**
 * A single treemap leaf. Field semantics depend on `group_by`:
 * - project → primary=cwd, secondary=model, tokens=total_tokens
 * - model   → primary=model, secondary=cwd, tokens=total_tokens
 * - tool    → primary=tool_name, secondary=cwd, tokens=call_count, error_count=failures, avg_duration_ms=avg latency
 */
export const TokensTreemapNodeSchema = z.object({
  primary: z.string(),
  secondary: z.string(),
  tokens: z.number(),
  cost_usd: z.number().nullable(),
  session_count: z.number(),
  error_count: z.number().optional(),
  avg_duration_ms: z.number().nullable().optional(),
})
export type TokensTreemapNode = z.infer<typeof TokensTreemapNodeSchema>

/** Response from /tokens/treemap. */
export const TokensTreemapResponseSchema = z.object({
  group_by: TokensTreemapGroupBySchema,
  nodes: z.array(TokensTreemapNodeSchema),
})
export type TokensTreemapResponse = z.infer<typeof TokensTreemapResponseSchema>

// ---- /tokens/prompt-distribution ----

/** Distribution of per-prompt input sizes from otel_events. */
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
