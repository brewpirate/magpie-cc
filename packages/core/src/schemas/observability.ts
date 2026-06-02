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

/** Response of `/api/tools/latency` — per-tool latency rows over the selected range. */
export const ToolLatencyResponseSchema = z.object({
  tools: z.array(ToolLatencySchema),
})
export type ToolLatencyResponse = z.infer<typeof ToolLatencyResponseSchema>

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

// ---- Attention ----

/** A single attention issue from the /attention feed. `type` is a machine-readable category; `message` is human-readable. */
export const AttentionIssueSchema = z.object({
  type: z.string(),
  message: z.string(),
})
export type AttentionIssue = z.infer<typeof AttentionIssueSchema>

// ─── Server query-layer row schemas ─────────────────────────────────────
// Raw `defineQuery` result rows for the observability routes — aggregates
// (COUNT/SUM/GROUP BY) and joined projections with no row-table to derive
// from, so each is a standalone object. Previously hand-declared in
// `packages/server/routes/observability.ts`; centralised here so the query
// vocabulary has one home. Names kept observability-specific to stay
// collision-free in the shared core namespace.

/** Hook/plugin fire counts per day. */
export const FiresRowSchema = z.object({
  hook_name: z.string().nullable(),
  plugin_name: z.string().nullable(),
  date: z.string(),
  fires: z.number().int(),
})

/** Per-project session/token/tool aggregate for the observability page. */
export const ObsByProjectRowSchema = z.object({
  cwd: z.string(),
  session_count: z.number().int(),
  effective_tokens: z.number().nullable(),
  tool_count: z.number().nullable(),
})
/** Type alias for {@link ObsByProjectRowSchema}. */
export type ObsByProjectRow = z.infer<typeof ObsByProjectRowSchema>

/**
 * Response envelope for `GET /sessions/by-project`. The server
 * inlines this shape in its `createRoute` response body today; we
 * give it a named schema so the dashboard can `.parse()` at the API
 * boundary instead of casting through `unknown`.
 */
export const ObsByProjectResponseSchema = z.object({
  projects: z.array(ObsByProjectRowSchema),
})
/** Type alias for {@link ObsByProjectResponseSchema}. */
export type ObsByProjectResponse = z.infer<typeof ObsByProjectResponseSchema>

/** Per-session subagent (Task tool) call counts. */
export const AgentFanoutRowSchema = z.object({
  session_id: z.string(),
  title: z.string().nullable(),
  agent_calls: z.number().int(),
})

/**
 * Response envelope for `GET /tools/agent-fanout`. Named so the
 * dashboard can `.parse()` at the API boundary instead of casting
 * through `unknown`.
 */
export const AgentFanoutResponseSchema = z.object({
  sessions: z.array(AgentFanoutRowSchema),
})
/** Type alias for {@link AgentFanoutResponseSchema}. */
export type AgentFanoutResponse = z.infer<typeof AgentFanoutResponseSchema>

/** Edit-tool accept/reject decision counts. */
export const EditDecisionRowSchema = z.object({
  tool_name: z.string().nullable(),
  decision: z.string().nullable(),
  count: z.number().int(),
})

/** Single summed-metric aggregate (`SUM(...) AS total`). */
export const MetricSumRowSchema = z.object({ total: z.number().nullable() })

/** Daily summed-metric aggregate. */
export const MetricDailyRowSchema = z.object({
  date: z.string(),
  metric_name: z.string(),
  total: z.number().nullable(),
})

/** API-error event detail row (OTEL). */
export const ApiErrorRowSchema = z.object({
  event_name: z.string().nullable(),
  tool_name: z.string().nullable(),
  error_message: z.string().nullable(),
  status_code: z.string().nullable(),
  attempt_count: z.number().nullable(),
  timestamp: z.iso.datetime().nullable(),
  model: z.string().nullable(),
  speed: z.string().nullable(),
  session_id: z.string().nullable(),
})
export type ApiErrorRow = z.infer<typeof ApiErrorRowSchema>

/**
 * Response of `/api/system/pressure` — agent-pressure signals. `recent_api_errors`
 * reuses {@link ApiErrorRowSchema} (the OTEL query row), so `event_name` /
 * `timestamp` are nullable here: the dashboard's previous non-null copy
 * over-claimed what the query actually returns.
 */
export const PressureDataSchema = z.object({
  retry_exhaustion_count: z.number(),
  retry_threshold: z.number(),
  compaction_count: z.number(),
  recent_api_errors: z.array(ApiErrorRowSchema),
})
export type PressureData = z.infer<typeof PressureDataSchema>

/** One OTEL event row (firehose / event detail views). */
export const OtelEventSchema = z.object({
  id: z.number(),
  event_name: z.string(),
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  timestamp: z.iso.datetime(),
  mcp_server_name: z.string().nullable(),
  mcp_tool_name: z.string().nullable(),
  error_message: z.string().nullable(),
  cwd: z.string().nullable().optional(),
})
export type OtelEvent = z.infer<typeof OtelEventSchema>

/** Sessions running longer than a staleness threshold. */
export const StaleSessionRowSchema = z.object({
  session_id: z.string(),
  started_at: z.iso.datetime(),
})

/** Daily cache input/read/create token trend. */
export const CacheTrendRowSchema = z.object({
  date: z.string(),
  input: z.number().nullable(),
  cache_read: z.number().nullable(),
  cache_create: z.number().nullable(),
})

/** Per-session tool sequence row (session_id + tool_name pairs). */
export const ToolSeqRowSchema = z.object({
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
})

/** Session-count + total-cost bucket for an outcome group. */
export const OutcomeBucketRowSchema = z.object({
  session_count: z.number().int(),
  total_cost: z.number(),
})

/** Single summed-cost aggregate (`SUM(cost_usd)`). */
export const CostUsdRowSchema = z.object({ cost_usd: z.number() })

/** Daily outcome-class counts for the cost-by-outcome panel. */
export const CostByOutcomeDailyRowSchema = z.object({
  date: z.string(),
  errored: z.number(),
  rate_limited: z.number(),
  truncated: z.number(),
  unfinished: z.number(),
  ok: z.number(),
})

/**
 * One answered-decision latency row, in minutes. The SQL scales the
 * JULIANDAY (day-unit) difference by 1440 to minutes, so the unit lives in
 * the field name (`latency_minutes`) rather than relying on the reader to
 * recall the scale factor.
 */
export const LatencyRowSchema = z.object({ latency_minutes: z.number() })

/** Single pending-count aggregate (`COUNT(*) AS pending_count`). */
export const PendingCountRowSchema = z.object({
  pending_count: z.number().int(),
})

/** Compaction-cliff session row (sessions compacted many times). */
export const CompactionCliffRowSchema = z.object({
  session_id: z.string().nullable(),
  title: z.string().nullable(),
  compaction_count: z.number().int(),
  cost_usd: z.number().nullable(),
  total_tokens: z.number().nullable(),
  tool_count: z.number().int(),
})

/** Edit-miss totals (total edits vs failures). */
export const EditMissesTotalsRowSchema = z.object({
  total_edits: z.number().int().nullable(),
  failure_count: z.number().int().nullable(),
})

/** Daily edit-miss counts. */
export const EditMissesDailyRowSchema = z.object({
  date: z.string(),
  total_edits: z.number().int(),
  failure_count: z.number().int(),
})

/** Per-session edit-miss failure counts. */
export const EditMissesSessionRowSchema = z.object({
  session_id: z.string(),
  failure_count: z.number().int(),
})

// ─── API response envelopes (drift-killers) ─────────────────────────────
// These contracts were declared in two places — server inline (loose
// `z.record(z.string(), z.unknown())` for per-row shapes) AND dashboard
// (strict row schemas). Adopting the dashboard's strict shape here so both
// sides reference the same contract. Per fix C, the server tightens to
// match; tsc surfaces any handler-return mismatches at compile time.

/** One row of the per-day hook-fire breakdown returned by `/api/hooks/activity`. */
export const HookActivityRowSchema = z.object({
  hook_name: z.string().nullable(),
  plugin_name: z.string().nullable(),
  date: z.string(),
  fires: z.number(),
})
export type HookActivityRow = z.infer<typeof HookActivityRowSchema>

/** Response of `/api/hooks/activity`. */
export const HookActivityResponseSchema = z.object({
  totalFires: z.number(),
  uniqueSessions: z.number(),
  daily: z.array(HookActivityRowSchema),
})
export type HookActivityResponse = z.infer<typeof HookActivityResponseSchema>

/** Per-tool accept-rate row inside the edit-decisions response. */
export const EditDecisionsByToolRowSchema = z.object({
  tool_name: z.string(),
  decision: z.enum(['accept', 'reject']),
  count: z.number(),
})
export type EditDecisionsByToolRow = z.infer<
  typeof EditDecisionsByToolRowSchema
>

/** Response of `/api/tools/edit-decisions`. */
export const EditDecisionsResponseSchema = z.object({
  total: z.number(),
  accepted: z.number(),
  accept_rate: z.number().nullable(),
  low_sample: z.boolean(),
  by_tool: z.array(EditDecisionsByToolRowSchema),
})
export type EditDecisionsResponse = z.infer<typeof EditDecisionsResponseSchema>
