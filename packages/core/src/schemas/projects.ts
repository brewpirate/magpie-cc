import { z } from 'zod'

/**
 * Query-layer row schemas for the projects route and the shared tool-latency
 * query lib. These are SQL aggregates / GROUP-BY projections with no row-table
 * to derive from, so each is a standalone object. Centralised here (rather than
 * hand-declared per-file) so the projects vocabulary has one home and the two
 * cross-file duplicates (`DurationRowSchema`, `ToolAggregateRowSchema`, shared
 * between `routes/projects.ts` and `lib/queries/tool-latency.ts`) collapse to a
 * single definition.
 */

/** One row of the projects master list (per-cwd rollup). */
export const ProjectListRowSchema = z.object({
  display_cwd: z.string(),
  raw_cwd: z.string().nullable(),
  session_count: z.number().int(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.iso.datetime().nullable(),
  is_active: z.number().int(),
})

/** Daily outcome-class counts for one project. */
export const DailyOutcomeRowSchema = z.object({
  date: z.string(),
  errored: z.number().int(),
  rate_limited: z.number().int(),
  truncated: z.number().int(),
  unfinished: z.number().int(),
  ok: z.number().int(),
  total: z.number().int(),
})

/**
 * Per-tool aggregate (call count, max latency, error count). Shared by the
 * projects tool-breakdown panel and the tool-latency query lib — one of the
 * cross-file duplicates this module consolidates.
 */
export const ToolAggregateRowSchema = z.object({
  tool_name: z.string(),
  call_count: z.number().int(),
  max_ms: z.number().nullable(),
  error_count: z.number().int(),
})

/** Per-model session/token/cost rollup for one project. */
export const ModelRowSchema = z.object({
  model: z.string(),
  session_count: z.number().int(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
})

/** Daily cache-token trend row for one project. */
export const CacheDayRowSchema = z.object({
  date: z.string(),
  cache_read: z.number().nullable(),
  input_tokens: z.number().nullable(),
  cache_create: z.number().nullable(),
})

/** Top-line KPI rollup for one project. */
export const KpiRowSchema = z.object({
  session_count: z.number().int(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.iso.datetime().nullable(),
})

/**
 * Single duration value (`duration_ms`). Shared by the projects route and the
 * tool-latency query lib — the second cross-file duplicate consolidated here.
 */
export const DurationRowSchema = z.object({ duration_ms: z.number() })

/** Per-tool duration row (tool_name + duration_ms). */
export const ToolDurationRowSchema = z.object({
  tool_name: z.string(),
  duration_ms: z.number(),
})

/** Daily token-trend row (avg/max tokens per day). */
export const TokenTrendRowSchema = z.object({
  day: z.string(),
  session_count: z.number().int(),
  avg_tokens: z.number().int(),
  max_tokens: z.number().int(),
})

/** Per-tool error-rate row. */
export const ToolErrorRowSchema = z.object({
  tool_name: z.string(),
  total_calls: z.number().int(),
  error_count: z.number().int(),
  error_rate: z.number(),
})

/** Per-subagent-type aggregate (count + token totals). */
export const SubagentTypeRowSchema = z.object({
  agent_type: z.string(),
  count: z.number().int(),
  avg_tokens: z.number().int(),
  total_tokens: z.number().int(),
})

/**
 * Single non-null cwd lookup row. Distinct from the session-domain
 * `SessionCwdRowSchema` (nullable cwd) — the projects queries only surface
 * non-null cwds, so the divergent nullability is intentional, not a dup.
 */
export const ProjectCwdRowSchema = z.object({ cwd: z.string() })
