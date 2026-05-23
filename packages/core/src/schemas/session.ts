import { z } from 'zod'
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
