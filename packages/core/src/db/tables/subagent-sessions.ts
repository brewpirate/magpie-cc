import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `subagent_sessions` table. Tracks Task-tool subagent
 * JSONL files that live under `<parent_dir>/<parent_session_id>/subagents/`.
 * Keyed by `agent_id` (not `session_id`) because subagent JSONLs reuse the
 * parent's session_id field, which would collide in the main sessions table.
 */
export const SubagentSessionRowSchema = z.object({
  agent_id: z.string(),
  parent_session_id: z.string(),
  parent_tool_use_id: z.string().nullable(),
  agent_type: z.string().nullable(),
  description: z.string().nullable(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  input_tokens: z.number().int().default(0),
  output_tokens: z.number().int().default(0),
  cache_read_tokens: z.number().int().default(0),
  cache_create_tokens: z.number().int().default(0),
  total_tokens: z.number().int().default(0),
  effective_tokens: z.number().int().default(0),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  event_count: z.number().int().default(0),
  jsonl_path: z.string(),
  file_mtime_ms: z.number().default(0),
  synced_at: z.iso.datetime(),
})

export type SubagentSessionRow = z.infer<typeof SubagentSessionRowSchema>

export const SubagentSessionRowInsertSchema = createInsertSchema(
  SubagentSessionRowSchema,
)
export const SubagentSessionRowUpdateSchema = createUpdateSchema(
  SubagentSessionRowSchema,
).extend({
  agent_id: z.string(),
})

export const CREATE_SUBAGENT_SESSIONS_DDL = zodToSqliteDDL({
  table: 'subagent_sessions',
  schema: SubagentSessionRowSchema,
  primaryKey: ['agent_id'],
})

export const SUBAGENT_SESSIONS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_subagent_parent ON subagent_sessions(parent_session_id, started_at)',
  'CREATE INDEX IF NOT EXISTS idx_subagent_parent_tooluse ON subagent_sessions(parent_tool_use_id)',
]
