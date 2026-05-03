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
