import { z } from 'zod'

// ---- Token usage ----

export const TokenUsageDaySchema = z.object({
  date: z.string(),
  model: z.string(),
  source: z.string(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
})
export type TokenUsageDay = z.infer<typeof TokenUsageDaySchema>

export const TokenUsageResponseSchema = z.object({
  totals: z.record(z.string(), z.number().nullable()),
  daily: z.array(TokenUsageDaySchema),
})
export type TokenUsageResponse = z.infer<typeof TokenUsageResponseSchema>

// ---- Cache ----

export const CacheResponseSchema = z.object({
  hit_rate: z.number(),
  low_sample: z.boolean(),
  billable_tokens: z.number(),
  daily: z.array(
    z.object({
      date: z.string(),
      hit_rate: z.number(),
      billable_tokens: z.number(),
    }),
  ),
})
export type CacheResponse = z.infer<typeof CacheResponseSchema>

// ---- Tool latency ----

export const ToolLatencySchema = z.object({
  tool_name: z.string(),
  call_count: z.number(),
  p50_ms: z.number().nullable(),
  p95_ms: z.number().nullable(),
  max_ms: z.number().nullable(),
  error_rate: z.number(),
})
export type ToolLatency = z.infer<typeof ToolLatencySchema>

// ---- Tool sequences ----

export const ToolSequencesResponseSchema = z.object({
  transitions: z.array(
    z.object({ from: z.string(), to: z.string(), count: z.number() }),
  ),
  thrashing_sessions: z.array(
    z.object({
      session_id: z.string(),
      pair: z.string(),
      cycles: z.number(),
    }),
  ),
  low_sample: z.boolean(),
})
export type ToolSequencesResponse = z.infer<typeof ToolSequencesResponseSchema>

// ---- Cache regression ----

export const CacheRegressionResponseSchema = z.object({
  today_rate: z.number(),
  trailing_median: z.number(),
  delta_pct: z.number(),
  regression_start_date: z.string().nullable(),
  severity: z.enum(['ok', 'warn', 'alert']),
  low_sample: z.boolean(),
})
export type CacheRegressionResponse = z.infer<
  typeof CacheRegressionResponseSchema
>

// ---- Cost by outcome ----

export const CostByOutcomeResponseSchema = z.object({
  by_outcome: z.array(
    z.object({
      outcome: z.string(),
      session_count: z.number(),
      total_cost: z.number(),
      median_cost: z.number().nullable(),
    }),
  ),
  daily: z.array(
    z.object({
      date: z.string(),
      errored: z.number(),
      rate_limited: z.number(),
      truncated: z.number(),
      unfinished: z.number(),
      ok: z.number(),
    }),
  ),
})
export type CostByOutcomeResponse = z.infer<typeof CostByOutcomeResponseSchema>

// ---- Decision latency ----

export const DecisionLatencyResponseSchema = z.object({
  p50_min: z.number().nullable(),
  p95_min: z.number().nullable(),
  max_min: z.number().nullable(),
  pending_past_p95: z.number(),
  histogram: z.array(z.object({ bucket: z.string(), count: z.number() })),
  low_sample: z.boolean(),
})
export type DecisionLatencyResponse = z.infer<
  typeof DecisionLatencyResponseSchema
>

// ---- Compaction cliff ----

export const CompactionCliffResponseSchema = z.object({
  sessions: z.array(
    z.object({
      session_id: z.string(),
      title: z.string().nullable(),
      compaction_count: z.number(),
      cost_usd: z.number().nullable(),
      total_tokens: z.number().nullable(),
      tool_count: z.number(),
    }),
  ),
  low_sample: z.boolean(),
})
export type CompactionCliffResponse = z.infer<
  typeof CompactionCliffResponseSchema
>

// ---- Edit misses ----

export const EditMissesResponseSchema = z.object({
  failure_count: z.number(),
  total_edits: z.number(),
  failure_rate: z.number().nullable(),
  low_sample: z.boolean(),
  daily: z.array(
    z.object({
      date: z.string(),
      failure_count: z.number(),
      total_edits: z.number(),
    }),
  ),
  top_sessions: z.array(
    z.object({ session_id: z.string(), failure_count: z.number() }),
  ),
})
export type EditMissesResponse = z.infer<typeof EditMissesResponseSchema>

// ---- Attention ----

export const AttentionIssueSchema = z.object({
  type: z.string(),
  message: z.string(),
})
export type AttentionIssue = z.infer<typeof AttentionIssueSchema>
