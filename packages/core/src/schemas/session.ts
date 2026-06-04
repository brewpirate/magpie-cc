import { z } from 'zod'
import { SessionPrRowSchema } from '../db/tables/session-prs'
import { SessionRowSchema } from '../db/tables/sessions'
import { SubagentSessionRowSchema } from '../db/tables/subagent-sessions'
import { ToolCallRowSchema } from '../db/tables/tool-calls'
import { TagSchema } from './tag'

/**
 * Shape of the top-level `forkedFrom` field Claude Code writes to a forked
 * session's JSONL lines. Issue #175. Used by sync to parse-not-cast when
 * reading line 0 of each JSONL.
 */
export const ForkedFromSchema = z.object({
  sessionId: z.string(),
  messageUuid: z.string(),
})
export type ForkedFrom = z.infer<typeof ForkedFromSchema>

/**
 * API-side projection of fork provenance — snake_case to match the rest of the
 * session payload. Issue #175.
 *
 * `root_exists` reflects whether the parent session row still exists in
 * `sessions` at query time — JSONL retention defaults to 30 days, so a
 * branch can outlive its root. The dashboard renders a link when
 * `root_exists` is true and a "(no longer available)" plain text fallback
 * otherwise, matching spec acceptance criterion 5.
 */
export const SessionForkInfoSchema = z.object({
  session_id: z.string(),
  message_uuid: z.string(),
  root_exists: z.boolean(),
})
export type SessionForkInfo = z.infer<typeof SessionForkInfoSchema>

/**
 * One git branch observed in a session's JSONL events (issue #178). The
 * primary chip in the UI is the row with `is_last_active: true` — matches
 * what the user's terminal showed at session end. Other rows surface in
 * the multi-chip list sorted by `last_seen_at` DESC.
 */
export const SessionGitBranchSchema = z.object({
  git_branch: z.string(),
  first_seen_at: z.iso.datetime(),
  last_seen_at: z.iso.datetime(),
  is_last_active: z.boolean(),
})
export type SessionGitBranch = z.infer<typeof SessionGitBranchSchema>

/**
 * Aggregate counts describing this session's place in its fork tree (issue
 * #180). Computed by recursive CTEs over `sessions.forked_from_session_id`
 * at query time.
 *
 * - `ancestor_count`: number of sessions on the chain from this session up
 *   to the root (exclusive of this session). 0 for sessions that were never
 *   forked from anything.
 * - `descendant_count`: total sessions in the subtree below this one
 *   (children, grandchildren, …). 0 for leaves.
 * - `max_depth`: deepest generation under this session. 0 when there are
 *   no descendants, 1 when only immediate children, 2+ when grandchildren
 *   exist. Drives the v5 "max depth +N" chip which renders only when ≥ 2.
 */
export const SessionLineageSummarySchema = z.object({
  ancestor_count: z.number().int().nonnegative(),
  descendant_count: z.number().int().nonnegative(),
  max_depth: z.number().int().nonnegative(),
})
export type SessionLineageSummary = z.infer<typeof SessionLineageSummarySchema>

/**
 * One pull request referenced by a session's `pr-link` events (issue #179).
 * State-less by design — the UI renders `#NNN` pills linking to `pr_url`;
 * PR open/merged/draft state is not stored because it drifts server-side.
 */
export const SessionPrSchema = z.object({
  pr_repository: z.string(),
  pr_number: z.number().int(),
  // Restrict to http(s) so a malformed value can't become a
  // `javascript:` href when rendered as a link. Real values are always
  // GitHub https URLs from Claude Code's `pr-link` events.
  pr_url: z.url({ protocol: /^https?$/ }),
  first_seen_at: z.iso.datetime(),
})
export type SessionPr = z.infer<typeof SessionPrSchema>

/**
 * One branch (child fork) of a session, surfaced on session detail. Issue
 * #175. `message_uuid` is the branch-point in this session (i.e. the branch's
 * `forkedFrom.messageUuid`), not the branch's own uuid.
 */
export const SessionBranchSchema = z.object({
  session_id: z.string(),
  started_at: z.iso.datetime().nullable(),
  message_uuid: z.string(),
  title: z.string().nullable(),
  user_title: z.string().nullable(),
  /**
   * MAX(event timestamp) for the branch — drives the live/idle/ended dot
   * in the lineage tree client-side. Issue #175.
   */
  last_event_ts: z.iso.datetime().nullable(),
  /**
   * Branch's own end timestamp (set only by `claude -p` `type:'result'`
   * events; null for interactive sessions). Used together with
   * {@link SessionBranchSchema.shape.last_event_ts} to classify lifecycle
   * state. Issue #175.
   */
  ended_at: z.iso.datetime().nullable(),
  /**
   * Number of sessions in the subtree under this branch — grandchildren,
   * great-grandchildren, etc. 0 when the branch is itself a leaf. Drives
   * the v5 "+N nested" chip on branch rows. Issue #180.
   */
  nested_count: z.number().int().nonnegative().default(0),
})
export type SessionBranch = z.infer<typeof SessionBranchSchema>

/**
 * Core session record returned by the sessions API. Derived from
 * {@link SessionRowSchema} by dropping internal accounting columns
 * (per-segment token counts, sync metadata, retry/duration fields). Adding a
 * column to the row schema flows through here automatically — explicitly
 * `.omit()` it if it's storage-only.
 *
 * `source` is overridden to nullable because legacy JSONL files may omit it;
 * the row schema's `.default('ide')` would silently coerce an absent field.
 */
export const SessionSchema = SessionRowSchema.omit({
  input_tokens: true,
  output_tokens: true,
  cache_read_tokens: true,
  cache_create_tokens: true,
  rate_limit_hit: true,
  duration_ms: true,
  synced_at: true,
}).extend({
  source: z.string().nullable(),
  /**
   * User-supplied title from `ops_session_overrides`. Independent of
   * `title` (which is sourced from JSONL `ai-title` events and re-written
   * by sync). The display rule is `user_title ?? title ?? fallback`; both
   * fields stay explicit so the UI can show "renamed from <ai-title>" if
   * it ever wants to. Issue #113.
   */
  user_title: z.string().nullable(),
  /** Tags attached to this session via `ops_session_tags`. Issue #113. */
  tags: z.array(TagSchema),
  /**
   * Derived flag: `true` iff some other session row points at this one via
   * `forked_from_session_id`. Computed at query time via a correlated EXISTS;
   * not stored. Default `false` so non-list endpoints that don't compute it
   * still satisfy this schema. Issue #175.
   */
  has_branches: z.boolean().default(false),
  /**
   * Claude account active when this session started, resolved via
   * `accountAtTime(started_at)` against the `account_switches` log (issue
   * #306, Phase 4). Null for sessions that began before the Phase 2
   * boundary (no retroactive attribution) or when the lookup wasn't
   * performed for a given endpoint. Defaults to null so non-list endpoints
   * that skip the lookup still satisfy this schema.
   */
  account_id: z.string().nullable().default(null),
})
export type Session = z.infer<typeof SessionSchema>

/**
 * Request body for `PATCH /sessions/:id/title`. `user_title: null` is the
 * "clear the override" path — accepted, not rejected, since the user can
 * undo a rename. Issue #113.
 */
export const RenameSessionBody = z.object({
  user_title: z.string().min(1).nullable(),
})
export type RenameSession = z.infer<typeof RenameSessionBody>

/**
 * Session that is currently active in Claude Code. Extends {@link SessionSchema}
 * with live state fields written by the heartbeat loop.
 */
export const LiveSessionSchema = SessionSchema.extend({
  state: z.string().nullable(),
  current_tool: z.string().nullable(),
})
export type LiveSession = z.infer<typeof LiveSessionSchema>

/** Response of `/api/sessions/live` — every session whose heartbeat is fresh. */
export const LiveSessionsResponseSchema = z.object({
  sessions: z.array(LiveSessionSchema),
})
export type LiveSessionsResponse = z.infer<typeof LiveSessionsResponseSchema>

/**
 * A subagent session spawned by a parent Claude Code session via the Task
 * tool. Derived from {@link SubagentSessionRowSchema} by omitting storage-only
 * columns (`parent_session_id` is part of the storage key but not surfaced
 * to API consumers; `model`, `cost_usd`, `jsonl_path`, `file_mtime_ms`,
 * `synced_at` are server-internal).
 */
export const SubagentSchema = SubagentSessionRowSchema.omit({
  parent_session_id: true,
  model: true,
  cost_usd: true,
  jsonl_path: true,
  file_mtime_ms: true,
  synced_at: true,
})
export type Subagent = z.infer<typeof SubagentSchema>

/**
 * A single tool invocation recorded against a session, surfaced on the
 * timeline endpoint. Derived from {@link ToolCallRowSchema} by omitting
 * `session_id` — the timeline endpoint already scopes to one session, so the
 * field is redundant in the response.
 */
export const ToolCallSchema = ToolCallRowSchema.omit({ session_id: true })
export type ToolCall = z.infer<typeof ToolCallSchema>

// ─── Server query-layer row schemas ─────────────────────────────────────
// Shapes returned by the sessions/triage/field-notes `defineQuery` handles.
// These were previously hand-declared in `packages/server/routes/sessions.ts`,
// `routes/triage.ts`, and `lib/field-notes-links.ts` — including two local
// `SessionRowSchema` declarations that shadowed the core table schema above.
// Centralised here so the row vocabulary has one home and projections stay
// anchored to the row schemas they derive from (see
// `.claude/rules/zod-schemas.md`). The raw query timeline tool-call result is
// not re-declared — it is exactly {@link ToolCallSchema}; the PR raw result is
// exactly {@link SessionPrSchema}'s fields minus URL validation, so it derives
// from the table schema rather than re-listing the columns.

/**
 * Minimal session projection for field-notes time-matching and triage ranking
 * (`session_id`, `cwd`, timestamps). Replaces the two local `SessionRowSchema`
 * declarations that shadowed the core table schema. Derived from
 * {@link SessionRowSchema} so a column rename propagates.
 */
export const SessionTimespanRowSchema = SessionRowSchema.pick({
  session_id: true,
  cwd: true,
  started_at: true,
  ended_at: true,
})
export type SessionTimespanRow = z.infer<typeof SessionTimespanRowSchema>

/**
 * The field-notes variant additionally carries `title` and `last_event_ts` so
 * the field-notes renderer can bound an open-ended session at "last activity".
 * Derived from {@link SessionRowSchema}.
 */
export const SessionFieldNotesRowSchema = SessionRowSchema.pick({
  session_id: true,
  cwd: true,
  title: true,
  started_at: true,
  ended_at: true,
  last_event_ts: true,
})
export type SessionFieldNotesRow = z.infer<typeof SessionFieldNotesRowSchema>

/**
 * Raw row for the session-detail SELECT (`SELECT s.*, o.user_title …`). The
 * route reads these three columns explicitly and relies on `looseObject` to
 * pass every other `sessions` column through unchanged for `attachTagsToSessions`.
 */
export const SessionDetailRowSchema = z.looseObject({
  session_id: z.string(),
  forked_from_session_id: z.string().nullable(),
  forked_from_message_uuid: z.string().nullable(),
})
export type SessionDetailRow = z.infer<typeof SessionDetailRowSchema>

/**
 * Shared explicit-column projection of a session row. Two server queries select
 * exactly this column set: the single-session `findSessionById` and the
 * multi-session list query (`buildListSessionsQueries`). It lives here, once, so
 * the picked columns stay in lockstep across both — a column added to one
 * projection must be added to the other or the queries drift apart.
 *
 * Derived from {@link SessionRowSchema} for the storage columns, then extended
 * with the two columns every session-projection SELECT computes: `has_branches`
 * (0/1 from a correlated EXISTS) and `user_title` (from `ops_session_overrides`).
 * `source` is overridden nullable because the SELECT may surface a legacy NULL.
 * The list query extends this further with its own `account_id` column.
 */
export const SessionProjectionRowSchema = SessionRowSchema.pick({
  session_id: true,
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
  forked_from_session_id: true,
  forked_from_message_uuid: true,
}).extend({
  source: z.string().nullable(),
  has_branches: z.number().int(),
  user_title: z.string().nullable(),
})
export type SessionProjectionRow = z.infer<typeof SessionProjectionRowSchema>

/**
 * Row for `findSessionById` — exactly the shared {@link SessionProjectionRowSchema}.
 * Kept as a named alias so the session-detail route reads in terms of its own
 * query rather than the generic projection.
 */
export const SessionByIdRowSchema: typeof SessionProjectionRowSchema =
  SessionProjectionRowSchema
export type SessionByIdRow = z.infer<typeof SessionByIdRowSchema>

/**
 * Raw PR row for `findSessionPrs`. Derived from the {@link SessionPrRowSchema}
 * table schema by dropping `session_id` (the query already scopes to one
 * session). `pr_url` stays a plain string here — the http(s) guard lives on
 * the API projection {@link SessionPrSchema}, which the route re-validates
 * through on output.
 */
export const SessionPrQueryRowSchema = SessionPrRowSchema.omit({
  session_id: true,
})
export type SessionPrQueryRow = z.infer<typeof SessionPrQueryRowSchema>

/**
 * Subagent row for `getSessionSubagents`. Derived from
 * {@link SubagentSessionRowSchema} — the surfaced columns minus the
 * server-internal ones (`parent_session_id`, `model`, `cost_usd`,
 * `jsonl_path`, `file_mtime_ms`, `synced_at`).
 */
export const SubagentRowSchema = SubagentSessionRowSchema.omit({
  parent_session_id: true,
  model: true,
  cost_usd: true,
  jsonl_path: true,
  file_mtime_ms: true,
  synced_at: true,
})
export type SubagentRow = z.infer<typeof SubagentRowSchema>

/**
 * Narrow subagent projection for the timeline lanes. Derived from
 * {@link SubagentSessionRowSchema}.
 */
export const SubagentSummaryRowSchema = SubagentSessionRowSchema.pick({
  agent_id: true,
  parent_tool_use_id: true,
  agent_type: true,
  description: true,
  total_tokens: true,
})
export type SubagentSummaryRow = z.infer<typeof SubagentSummaryRowSchema>

/**
 * Raw row for `findSessionBranches` (pre-mapping). The route appends
 * `nested_count` after the query and re-validates through
 * {@link SessionBranchSchema}.
 */
export const SessionBranchRowSchema = z.object({
  session_id: z.string(),
  started_at: z.iso.datetime().nullable(),
  message_uuid: z.string(),
  title: z.string().nullable(),
  last_event_ts: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  user_title: z.string().nullable(),
})
export type SessionBranchRow = z.infer<typeof SessionBranchRowSchema>

/**
 * Raw row for `findSessionGitBranches` (pre-mapping). `is_last_active` arrives
 * as 0/1 from SQLite; the route coerces to boolean before parsing through
 * {@link SessionGitBranchSchema}. Named with a `Query` qualifier to avoid
 * colliding with the `SessionGitBranchRowSchema` table schema in core.
 */
export const SessionGitBranchQueryRowSchema = z.object({
  git_branch: z.string(),
  first_seen_at: z.iso.datetime(),
  last_seen_at: z.iso.datetime(),
  is_last_active: z.number().int(),
})
export type SessionGitBranchQueryRow = z.infer<
  typeof SessionGitBranchQueryRowSchema
>

/** Recursive-CTE result row for `findSessionDescendants`. */
export const SessionDescendantRowSchema = z.object({
  session_id: z.string(),
  depth: z.number().int(),
  first_branch_id: z.string(),
})
export type SessionDescendantRow = z.infer<typeof SessionDescendantRowSchema>

/** cwd + session-count + last-active aggregate row (sessions-by-project). */
export const SessionProjectRowSchema = z.object({
  cwd: z.string(),
  session_count: z.number().int(),
  last_active: z.iso.datetime().nullable(),
})
export type SessionProjectRow = z.infer<typeof SessionProjectRowSchema>

/** Single nullable-cwd lookup row. */
export const SessionCwdRowSchema = z.object({ cwd: z.string().nullable() })
export type SessionCwdRow = z.infer<typeof SessionCwdRowSchema>

/** Started/ended timespan row for the session timeline window query. */
export const SessionTimelineWindowRowSchema = z.object({
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
})
export type SessionTimelineWindowRow = z.infer<
  typeof SessionTimelineWindowRowSchema
>

/** EXISTS-probe row (`SELECT 1 AS exists_row …`). */
export const SessionExistsRowSchema = z.object({
  exists_row: z.number().int(),
})
export type SessionExistsRow = z.infer<typeof SessionExistsRowSchema>

// ─── API response envelopes ─────────────────────────────────────────────
// One contract per endpoint, shared by the server's `createRoute({responses})`
// and the dashboard's `apiFetch({schema})` parse boundary. Previously declared
// in two places (server inline + `dashboard/lib/schemas.ts`); centralising here
// so the contract has one home and drift fails at compile time, not runtime.

/** `GET /api/sessions` paginated list envelope. */
export const SessionsResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  sessions: z.array(SessionSchema),
})
export type SessionsResponse = z.infer<typeof SessionsResponseSchema>

/**
 * `GET /api/sessions/:id` detail envelope. The server wraps the session row
 * (with `user_title` + `tags` from the Phase 1 LEFT JOIN) alongside its
 * tool-call list. The detail page only consumes `.session`; `tools` is kept as
 * `unknown[]` deliberately — validating it would couple this schema to a
 * server shape nothing depends on. Issue #113 Phase 2. The lineage fields
 * (`forked_from`, `branches`, `git_branches`, `pullRequests`, `lineage_summary`) carry
 * `.default(...)` so older server deployments without those fields still
 * parse — they were added in #175/#178/#179/#180.
 */
export const SessionDetailResponseSchema = z.object({
  session: SessionSchema,
  tools: z.array(z.unknown()),
  forked_from: SessionForkInfoSchema.nullable().default(null),
  branches: z.array(SessionBranchSchema).default([]),
  git_branches: z.array(SessionGitBranchSchema).default([]),
  pullRequests: z.array(SessionPrSchema).default([]),
  lineage_summary: SessionLineageSummarySchema.default({
    ancestor_count: 0,
    descendant_count: 0,
    max_depth: 0,
  }),
})
export type SessionDetailResponse = z.infer<typeof SessionDetailResponseSchema>

/** One day's row in the `GET /api/sessions/outcomes` daily breakdown. */
export const OutcomeDaySchema = z.object({
  date: z.string(),
  errored: z.number(),
  rate_limited: z.number(),
  truncated: z.number(),
  unfinished: z.number(),
  ok: z.number(),
  total: z.number(),
})
export type OutcomeDay = z.infer<typeof OutcomeDaySchema>

/** Envelope returned by `GET /api/sessions/outcomes`. */
export const SessionOutcomesResponseSchema = z.object({
  daily: z.array(OutcomeDaySchema),
})
export type SessionOutcomesResponse = z.infer<
  typeof SessionOutcomesResponseSchema
>

/** One main-thread tool call on the session timeline (`main_lane` element). */
export const TimelineEventSchema = z.object({
  timestamp_ms: z.number(),
  tool_use_id: z.string(),
  tool_name: z.string(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})
export type TimelineEvent = z.infer<typeof TimelineEventSchema>

/**
 * Response of `/api/sessions/{id}/timeline` — a multi-lane view: the main
 * thread, parallel agent lanes, and skill / error markers. All `*_ms` fields
 * are epoch milliseconds.
 */
export const SessionTimelineSchema = z.object({
  session_id: z.string(),
  started_ms: z.number(),
  ended_ms: z.number().nullable(),
  duration_ms: z.number(),
  main_lane: z.array(TimelineEventSchema),
  agent_lanes: z.array(
    z.object({
      tool_use_id: z.string(),
      label: z.string(),
      agent_type: z.string().nullable(),
      agent_id: z.string().nullable(),
      started_ms: z.number(),
      ended_ms: z.number(),
      token_cost: z.number().nullable(),
    }),
  ),
  skill_markers: z.array(
    z.object({
      timestamp_ms: z.number(),
      // null when the upstream ingest didn't capture the skill's input.name.
      skill_name: z.string().nullable(),
      tool_use_id: z.string(),
    }),
  ),
  error_markers: z.array(
    z.object({
      timestamp_ms: z.number(),
      tool_name: z.string(),
      message: z.string(),
      tool_use_id: z.string(),
    }),
  ),
})
export type SessionTimeline = z.infer<typeof SessionTimelineSchema>

/**
 * One row of a session's parsed JSONL stream (conversation endpoints).
 * `.passthrough()` keeps unknown fields the server may add — the wire format
 * evolves faster than the dashboard's typed surface, and forwarding extra
 * metadata beats dropping it on parse.
 */
export const SessionEventSchema = z
  .object({
    uuid: z.string().optional(),
    parentUuid: z.string().nullable().optional(),
    parentToolUseId: z.string().nullable().optional(),
    type: z.string(),
    timestamp: z.iso.datetime().optional(),
    ts_ms: z.number().optional(),
    forkedFrom: z
      .object({ sessionId: z.string(), messageUuid: z.string() })
      .nullable()
      .optional(),
    message: z
      .object({
        role: z.string().optional(),
        content: z.unknown().optional(),
        usage: z
          .object({
            input_tokens: z.number().optional(),
            output_tokens: z.number().optional(),
            cache_read_input_tokens: z.number().optional(),
            cache_creation_input_tokens: z.number().optional(),
          })
          .optional(),
      })
      .optional(),
    event_index: z.number(),
    byte_offset: z.number(),
  })
  .passthrough()
export type SessionEvent = z.infer<typeof SessionEventSchema>
