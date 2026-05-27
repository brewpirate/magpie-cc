import { z } from 'zod'
import { SessionRowSchema } from '../db/tables/sessions'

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

// ─── API contract schemas ───────────────────────────────────────────────
// These are the response envelopes the projects routes emit AFTER the SQL
// query layer transforms its rows. Distinct from the query-row schemas above
// (those describe what `defineQuery` returns; these describe what the route
// `c.json(...)` emits). The two layers share field names but differ in shape:
// e.g. ProjectListItemSchema has `hash` + `is_active: boolean` while
// ProjectListRowSchema (the query layer) lacks `hash` and uses an int `0/1`
// for is_active — the route handler adds the hash and coerces the int.
//
// Previously declared inline in `packages/dashboard/src/lib/schemas.ts`;
// promoted here so both sides reference the same contract.

/**
 * One row of the master projects list. `hash` is the dashboard's URL-safe
 * cwd identifier (derived from the raw cwd); `display_cwd` is what panels
 * render. `is_active` is the route-layer coercion of the query layer's
 * integer 0/1.
 */
export const ProjectListItemSchema = z.object({
  hash: z.string(),
  display_cwd: z.string(),
  raw_cwd: z.string().nullable(),
  session_count: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.iso.datetime().nullable(),
  is_active: z.boolean(),
})
export type ProjectListItem = z.infer<typeof ProjectListItemSchema>

/** Response of `/api/projects` — every project the user has worked in. */
export const ProjectListResponseSchema = z.object({
  projects: z.array(ProjectListItemSchema),
})
export type ProjectListResponse = z.infer<typeof ProjectListResponseSchema>

/**
 * Response of `/api/projects/{hash}` — one project's headline KPIs.
 * `p95_tool_ms` is null when the project has no successful tool calls in the
 * selected window. Differs from `ProjectListItemSchema` by replacing
 * `is_active` with `p95_tool_ms`: the detail page wants latency, not a "still
 * active right now" badge.
 */
export const ProjectDetailSchema = ProjectListItemSchema.omit({
  is_active: true,
}).extend({
  p95_tool_ms: z.number().nullable(),
})
export type ProjectDetail = z.infer<typeof ProjectDetailSchema>

/** One day of outcome-class counts for one project's timeline panel. */
export const ProjectTimelineDaySchema = z.object({
  date: z.string(),
  errored: z.number(),
  rate_limited: z.number(),
  truncated: z.number(),
  unfinished: z.number(),
  ok: z.number(),
  total: z.number(),
})
export type ProjectTimelineDay = z.infer<typeof ProjectTimelineDaySchema>

/** Response of `/api/projects/{hash}/timeline` — daily outcome breakdown. */
export const ProjectTimelineResponseSchema = z.object({
  daily: z.array(ProjectTimelineDaySchema),
})
export type ProjectTimelineResponse = z.infer<
  typeof ProjectTimelineResponseSchema
>

/**
 * Per-tool aggregate as shaped for the projects tool-breakdown panel.
 * Note: `p95_ms` here vs `max_ms` in {@link ToolAggregateRowSchema} — the
 * query layer reports max latency; the panel renders p95. The route's
 * percentile computation is what produces this shape.
 */
export const ProjectToolRowSchema = z.object({
  tool_name: z.string(),
  call_count: z.number(),
  p95_ms: z.number().nullable(),
  error_rate: z.number(),
})
export type ProjectToolRow = z.infer<typeof ProjectToolRowSchema>

/** Response of `/api/projects/{hash}/tools` — per-tool calls/p95/error-rate. */
export const ProjectToolsResponseSchema = z.object({
  tools: z.array(ProjectToolRowSchema),
})
export type ProjectToolsResponse = z.infer<typeof ProjectToolsResponseSchema>

/** Per-model rollup row inside the project's models panel. */
export const ProjectModelRowSchema = z.object({
  model: z.string(),
  session_count: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
})
export type ProjectModelRow = z.infer<typeof ProjectModelRowSchema>

/** Response of `/api/projects/{hash}/models` — model-usage rollup. */
export const ProjectModelsResponseSchema = z.object({
  models: z.array(ProjectModelRowSchema),
})
export type ProjectModelsResponse = z.infer<typeof ProjectModelsResponseSchema>

/**
 * Daily cache row as shaped for the projects cache panel. Note: `hit_rate`
 * is the panel-friendly precomputed ratio; the query layer's
 * {@link CacheDayRowSchema} returns the raw counters (`cache_read`,
 * `cache_create`, `input_tokens`) — the route computes hit_rate from those.
 */
export const ProjectCacheDaySchema = z.object({
  date: z.string(),
  hit_rate: z.number(),
  cache_read: z.number(),
  total_input: z.number(),
})
export type ProjectCacheDay = z.infer<typeof ProjectCacheDaySchema>

/** Response of `/api/projects/{hash}/cache` — daily hit-rate + overall. */
export const ProjectCacheResponseSchema = z.object({
  daily: z.array(ProjectCacheDaySchema),
  overall_hit_rate: z.number(),
})
export type ProjectCacheResponse = z.infer<typeof ProjectCacheResponseSchema>

/**
 * One row of the project-scoped session list. This is a NARROW projection —
 * the `/projects/{hash}/sessions` query selects only the columns the sessions
 * table renders (it does NOT join tags or compute fork lineage), so this is
 * deliberately a subset of the full {@link SessionSchema}. Using full
 * `SessionSchema` here would over-claim the contract: the route never emits
 * `tags`, `forked_from_*`, `resume_count`, etc. for this list.
 *
 * Derived via {@link SessionRowSchema}`.pick()` (per the Derive-Don't-Parallel-
 * Declare rule) so column-type changes propagate instead of drifting. The
 * picked columns are exactly the 14 the query SELECTs — note this inherits
 * `source: z.string().default('ide')` (non-null) from the row schema, not the
 * nullable form a hand-written copy previously used.
 */
export const ProjectSessionRowSchema = SessionRowSchema.pick({
  session_id: true,
  source: true,
  cwd: true,
  git_branch: true,
  model: true,
  started_at: true,
  ended_at: true,
  last_event_ts: true,
  total_tokens: true,
  effective_tokens: true,
  cost_usd: true,
  error_count: true,
  stop_reason: true,
  title: true,
})
export type ProjectSessionRow = z.infer<typeof ProjectSessionRowSchema>

/**
 * Response of `/api/projects/{hash}/sessions` — paginated session list scoped
 * to this project. The `sessions` array uses the narrow
 * {@link ProjectSessionRowSchema} (NOT full `SessionSchema`) because that is
 * the exact projection the route's query returns; the dashboard's
 * ProjectSessionsCard only renders those columns.
 */
export const ProjectSessionsResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  sessions: z.array(ProjectSessionRowSchema),
})
export type ProjectSessionsResponse = z.infer<
  typeof ProjectSessionsResponseSchema
>

/** One day in the project's token-trend chart. */
export const ProjectTokenTrendDaySchema = z.object({
  day: z.string(),
  session_count: z.number(),
  avg_tokens: z.number(),
  max_tokens: z.number(),
})
export type ProjectTokenTrendDay = z.infer<typeof ProjectTokenTrendDaySchema>

/** Response of `/api/projects/{hash}/token-trend` — daily avg/max + overall. */
export const ProjectTokenTrendResponseSchema = z.object({
  daily: z.array(ProjectTokenTrendDaySchema),
  overall: z.object({
    avg_tokens: z.number(),
    max_tokens: z.number(),
  }),
})
export type ProjectTokenTrendResponse = z.infer<
  typeof ProjectTokenTrendResponseSchema
>

/** Per-tool error-rate row inside the projects tool-errors panel. */
export const ProjectToolErrorRowSchema = z.object({
  tool_name: z.string(),
  total_calls: z.number(),
  error_count: z.number(),
  error_rate: z.number(),
})
export type ProjectToolErrorRow = z.infer<typeof ProjectToolErrorRowSchema>

/** Response of `/api/projects/{hash}/tool-errors` — per-tool error rates. */
export const ProjectToolErrorsResponseSchema = z.object({
  tools: z.array(ProjectToolErrorRowSchema),
})
export type ProjectToolErrorsResponse = z.infer<
  typeof ProjectToolErrorsResponseSchema
>

/** Per-subagent-type aggregate as shaped for the projects subagents panel. */
export const ProjectSubagentTypeRowSchema = z.object({
  agent_type: z.string(),
  count: z.number(),
  avg_tokens: z.number(),
  total_tokens: z.number(),
})
export type ProjectSubagentTypeRow = z.infer<
  typeof ProjectSubagentTypeRowSchema
>

/** Response of `/api/projects/{hash}/subagents` — subagent-type rollup + totals. */
export const ProjectSubagentsResponseSchema = z.object({
  by_type: z.array(ProjectSubagentTypeRowSchema),
  total_count: z.number(),
  total_tokens: z.number(),
})
export type ProjectSubagentsResponse = z.infer<
  typeof ProjectSubagentsResponseSchema
>

/**
 * One project-memory file (the list-view shape, without `body`). `enabled`
 * is false when the file is renamed with a `.disabled` suffix — the audit
 * panel exposes both states.
 */
export const ProjectMemoryItemSchema = z.object({
  filename: z.string(),
  name: z.string(),
  description: z.string(),
  type: z.string(),
  enabled: z.boolean(),
})
export type ProjectMemoryItem = z.infer<typeof ProjectMemoryItemSchema>

/**
 * Detail-view extension of {@link ProjectMemoryItemSchema} — adds the full
 * markdown `body`. List-view schemas omit the body to keep the index page
 * payload small; this schema is parsed only on detail-fetch paths.
 */
export const ProjectMemoryDetailSchema = ProjectMemoryItemSchema.extend({
  body: z.string(),
})
export type ProjectMemoryDetail = z.infer<typeof ProjectMemoryDetailSchema>

/** Response of `/api/projects/{hash}/memory` — list of memory files. */
export const ProjectMemoryListResponseSchema = z.object({
  items: z.array(ProjectMemoryItemSchema),
})
export type ProjectMemoryListResponse = z.infer<
  typeof ProjectMemoryListResponseSchema
>

/**
 * Response of `/api/projects/{hash}/memory/audit` — drift between the
 * MEMORY.md index and the on-disk files. `missing` = files indexed but
 * not on disk; `extra` = files on disk but not indexed.
 */
export const ProjectMemoryAuditSchema = z.object({
  missing: z.array(z.string()),
  extra: z.array(z.string()),
  ok: z.boolean(),
})
export type ProjectMemoryAudit = z.infer<typeof ProjectMemoryAuditSchema>
