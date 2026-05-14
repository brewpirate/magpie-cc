import { z } from 'zod'
import { SessionRowSchema } from '../db/tables/sessions'
import { SubagentSessionRowSchema } from '../db/tables/subagent-sessions'
import { ToolCallRowSchema } from '../db/tables/tool-calls'
import { TagSchema } from './tag'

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
