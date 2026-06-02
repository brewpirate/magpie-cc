import { z } from 'zod'

/**
 * Window selector accepted by every endpoint that aggregates over a time
 * window — either a named preset (`today` / `24h` / `7d` / `30d`) or an
 * explicit `[from, to]` pair. Used by the dashboard's API client and by
 * Hono route schemas so the boundary stays consistent.
 */
export const WindowQuerySchema = z.union([
  z.object({ range: z.enum(['today', '24h', '7d', '30d']) }),
  z.object({ from: z.string(), to: z.string() }),
])
export type WindowQuery = z.infer<typeof WindowQuerySchema>

/**
 * Tokens-page request shape — {@link WindowQuerySchema} plus an optional
 * `cwd` working-directory filter and an optional `account_id` facet
 * (issue #306, Phase 4). Every Tokens-page endpoint accepts this; the
 * server's account-facet predicate short-circuits on omission.
 */
export const TokensQuerySchema = z.union([
  z.object({
    range: z.enum(['today', '24h', '7d', '30d']),
    cwd: z.string().optional(),
    account_id: z.string().optional(),
  }),
  z.object({
    from: z.string(),
    to: z.string(),
    cwd: z.string().optional(),
    account_id: z.string().optional(),
  }),
])
export type TokensQuery = z.infer<typeof TokensQuerySchema>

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
  bucketStart: z.string(),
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
      bucketStart: z.string(),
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
      bucketStart: z.string(),
      hit_rate: z.number().nullable(),
      billable: z.number(),
    }),
  ),
  create_spikes: z.array(
    z.object({ bucketStart: z.string(), cache_create_tokens: z.number() }),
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
  count: z.number(),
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

// ─── Server query-layer row schemas ─────────────────────────────────────
// Raw `defineQuery` result shapes for the tokens routes. The by-* SQL queries
// return the response-row columns minus the fields the route computes in JS
// afterward (`share`, percentiles), so these derive from the response row
// schemas above via `.omit` rather than re-listing columns. The standalone
// ones below have no response-schema counterpart. Previously hand-declared in
// `packages/server/routes/tokens.ts`.

/** `by-model` SQL result before the route computes `share`. */
export const TokensByModelQueryRowSchema = TokensByModelRowSchema.omit({
  share: true,
})
export type TokensByModelQueryRow = z.infer<typeof TokensByModelQueryRowSchema>

/** `by-project` SQL result before the route computes `share`. */
export const TokensByProjectQueryRowSchema = TokensByProjectRowSchema.omit({
  share: true,
})
export type TokensByProjectQueryRow = z.infer<
  typeof TokensByProjectQueryRowSchema
>

/** `by-tool` SQL result before the route computes the p50/p95 percentiles. */
export const TokensByToolQueryRowSchema = TokensByToolRowSchema.omit({
  p50_input_tokens: true,
  p95_input_tokens: true,
})
export type TokensByToolQueryRow = z.infer<typeof TokensByToolQueryRowSchema>

/** Peak-burn bucket aggregate (`bucket`, summed `total_tokens`). */
export const TokensPeakBurnRowSchema = z.object({
  bucket: z.string(),
  total_tokens: z.number(),
})
export type TokensPeakBurnRow = z.infer<typeof TokensPeakBurnRowSchema>

/**
 * One prompt-length value per row (`SELECT prompt_length AS length`). The
 * distribution route collects every row's `length` and computes the
 * percentiles/histogram in JS — this is raw per-event data, not an aggregate.
 */
export const TokensPromptLengthRowSchema = z.object({ length: z.number() })
export type TokensPromptLengthRow = z.infer<typeof TokensPromptLengthRowSchema>

/** Per-tool input-token value row (`tool_name`, `input_tokens`). */
export const TokensToolValueRowSchema = z.object({
  tool_name: z.string(),
  input_tokens: z.number(),
})
export type TokensToolValueRow = z.infer<typeof TokensToolValueRowSchema>
