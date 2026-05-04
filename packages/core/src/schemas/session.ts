import { z } from 'zod'

/**
 * Core session record as stored in the database and returned by the sessions
 * API. `source` is nullable because legacy JSONL files may omit the field.
 */
export const SessionSchema = z.object({
  session_id: z.string(),
  source: z.string().nullable(),
  cwd: z.string().nullable(),
  git_branch: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  error_count: z.number(),
  stop_reason: z.string().nullable(),
  title: z.string().nullable(),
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
 * tool. Token columns and `event_count` default to 0 in the DDL
 * (`subagent_sessions` table), so they are non-nullable; everything else is
 * nullable because the JSONL may be missing or partially synced.
 */
export const SubagentSchema = z.object({
  agent_id: z.string(),
  parent_tool_use_id: z.string().nullable(),
  agent_type: z.string().nullable(),
  description: z.string().nullable(),
  cwd: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  duration_ms: z.number().nullable(),
  event_count: z.number(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
})
export type Subagent = z.infer<typeof SubagentSchema>

/**
 * A single tool invocation recorded against a session, surfaced on the
 * timeline endpoint. `error` carries the truncated error message when the
 * call failed, otherwise null.
 */
export const ToolCallSchema = z.object({
  tool_use_id: z.string(),
  tool_name: z.string(),
  ts: z.string(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})
export type ToolCall = z.infer<typeof ToolCallSchema>
