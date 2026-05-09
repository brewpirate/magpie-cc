import { z } from 'zod'
import { SessionRowSchema } from '../db/tables/sessions'
import { SubagentSessionRowSchema } from '../db/tables/subagent-sessions'
import { ToolCallRowSchema } from '../db/tables/tool-calls'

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
})
export type Session = z.infer<typeof SessionSchema>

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
