import { z } from 'zod'

// ---- Token usage ----

/** Daily token breakdown row from the /usage/tokens endpoint, keyed by model and source. */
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

/** Response from /usage/tokens — aggregate totals plus the daily breakdown. */
export const TokenUsageResponseSchema = z.object({
  totals: z.record(z.string(), z.number().nullable()),
  daily: z.array(TokenUsageDaySchema),
})
export type TokenUsageResponse = z.infer<typeof TokenUsageResponseSchema>

// ---- Cache ----

/** Cache efficiency result from /usage/cache. `hit_rate` is a 0–1 fraction; `billable_tokens` excludes cache reads. */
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

/** Per-tool latency row from /tools/latency. All `*_ms` fields are milliseconds; `error_rate` is 0–1. */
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

/** Tool transition and thrash-detection result from /tools/sequences. `cycles` counts alternating A→B→A→B repetitions. */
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

/**
 * Cache hit-rate regression result from /usage/cache/regression.
 * `delta_pct` is percentage points (today_rate − trailing_median) × 100.
 * `severity` is `'ok'` | `'warn'` (≥−10pp) | `'alert'` (≥−20pp).
 */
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

/** Session cost bucketed by outcome from /sessions/cost-by-outcome. `daily` rows carry cost sums per outcome category. */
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

/**
 * HITL decision response-time distribution from /decisions/latency.
 * All `*_min` fields are minutes. `pending_past_p95` counts decisions still
 * open beyond the p95 latency threshold.
 */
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

/** Sessions that compacted 2+ times, from /sessions/compaction-cliff. High compaction counts indicate context pressure. */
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

/** Edit/MultiEdit failure rate from /tools/edit-misses. `failure_rate` is null when `total_edits` is 0. */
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

// ---- MCP usage treemap ----

/** Per-server-and-tool call counts + error counts from /otel/mcp-usage. */
export const McpUsageResponseSchema = z.object({
  rows: z.array(
    z.object({
      server: z.string(),
      tool: z.string(),
      calls: z.number(),
      errors: z.number(),
    }),
  ),
})
export type McpUsageResponse = z.infer<typeof McpUsageResponseSchema>

// ---- Model stats (radar) ----

/** Per-model aggregated metrics from /usage/model-stats for radar comparison. */
export const ModelStatsResponseSchema = z.object({
  models: z.array(
    z.object({
      model: z.string(),
      total_tokens: z.number(),
      cache_read_tokens: z.number(),
      cost_usd: z.number(),
      calls: z.number(),
      errors: z.number(),
      avg_latency_ms: z.number().nullable(),
    }),
  ),
})
export type ModelStatsResponse = z.infer<typeof ModelStatsResponseSchema>

// ---- API error taxonomy ----

/** Daily API error counts by status code from /otel/api-errors-by-code. */
export const ApiErrorsByCodeResponseSchema = z.object({
  rows: z.array(
    z.object({
      date: z.string(),
      status_code: z.string(),
      count: z.number(),
    }),
  ),
})
export type ApiErrorsByCodeResponse = z.infer<
  typeof ApiErrorsByCodeResponseSchema
>

// ---- Event type distribution ----

/** Daily event type breakdown from /otel/event-distribution. */
export const EventDistributionResponseSchema = z.object({
  rows: z.array(
    z.object({
      date: z.string(),
      event_name: z.string(),
      count: z.number(),
    }),
  ),
})
export type EventDistributionResponse = z.infer<
  typeof EventDistributionResponseSchema
>

// ---- Skill health ----

/** Per-skill hook fire counts, failure counts, and avg duration from /tools/skill-health. */
export const SkillHealthResponseSchema = z.object({
  skills: z.array(
    z.object({
      skill_name: z.string(),
      fires: z.number(),
      failures: z.number(),
      avg_ms: z.number().nullable(),
    }),
  ),
})
export type SkillHealthResponse = z.infer<typeof SkillHealthResponseSchema>

// ---- Model mix over time ----

/** Daily model cost share from /usage/model-mix. */
export const ModelMixResponseSchema = z.object({
  rows: z.array(
    z.object({
      date: z.string(),
      model: z.string(),
      cost_usd: z.number(),
    }),
  ),
})
export type ModelMixResponse = z.infer<typeof ModelMixResponseSchema>

// ---- Decision volume ----

/** Daily decision created vs answered volume from /decisions/volume. */
export const DecisionVolumeResponseSchema = z.object({
  rows: z.array(
    z.object({
      date: z.string(),
      created: z.number(),
      answered: z.number(),
    }),
  ),
})
export type DecisionVolumeResponse = z.infer<
  typeof DecisionVolumeResponseSchema
>

// ---- Tool size vs latency scatter ----

/** Tool result size vs duration scatter points from /tools/size-latency. */
export const ToolSizeLatencyResponseSchema = z.object({
  points: z.array(
    z.object({
      tool_name: z.string(),
      size_bytes: z.number(),
      duration_ms: z.number(),
      success: z.boolean(),
    }),
  ),
})
export type ToolSizeLatencyResponse = z.infer<
  typeof ToolSizeLatencyResponseSchema
>

// ---- Prompt length vs cost scatter ----

/** Per-session prompt length vs cost scatter points from /usage/prompt-cost. */
export const PromptCostResponseSchema = z.object({
  points: z.array(
    z.object({
      session_id: z.string(),
      model: z.string(),
      total_prompt_length: z.number(),
      total_cost: z.number(),
    }),
  ),
})
export type PromptCostResponse = z.infer<typeof PromptCostResponseSchema>

// ---- Edit decisions ----

/** Tool decision accept/reject breakdown from /tools/edit-decisions. `accept_rate` is null when no decisions exist. */
export const EditDecisionsResponseSchema = z.object({
  total: z.number(),
  accepted: z.number(),
  accept_rate: z.number().nullable(),
  low_sample: z.boolean(),
  by_tool: z.array(
    z.object({
      tool_name: z.string(),
      decision: z.string(),
      count: z.number(),
    }),
  ),
})
export type EditDecisionsResponse = z.infer<typeof EditDecisionsResponseSchema>

// ---- System pressure ----

/** System pressure indicators from /system/pressure — retry exhaustion, context compactions, and recent API errors. */
export const PressureResponseSchema = z.object({
  retry_exhaustion_count: z.number(),
  retry_threshold: z.number(),
  compaction_count: z.number(),
  recent_api_errors: z.array(
    z.object({
      event_name: z.string(),
      tool_name: z.string().nullable(),
      error_message: z.string().nullable(),
      status_code: z.string().nullable(),
      attempt_count: z.number().nullable(),
      timestamp: z.string(),
    }),
  ),
})
export type PressureResponse = z.infer<typeof PressureResponseSchema>

// ---- Attention ----

/** A single attention issue from the /attention feed. `type` is a machine-readable category; `message` is human-readable. */
export const AttentionIssueSchema = z.object({
  type: z.string(),
  message: z.string(),
})
export type AttentionIssue = z.infer<typeof AttentionIssueSchema>
