import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `tool_calls` table. One row per tool invocation within a
 * session, keyed by `(session_id, tool_use_id)`.
 */
export const ToolCallRowSchema = z.object({
  session_id: z.string(),
  tool_use_id: z.string(),
  tool_name: z.string(),
  timestamp: z.iso.datetime(),
  duration_ms: z.number().int().nullable(),
  error: z.string().nullable(),
})

export type ToolCallRow = z.infer<typeof ToolCallRowSchema>

export const ToolCallRowInsertSchema = createInsertSchema(ToolCallRowSchema)

export const CREATE_TOOL_CALLS_DDL = zodToSqliteDDL({
  table: 'tool_calls',
  schema: ToolCallRowSchema,
  primaryKey: ['session_id', 'tool_use_id'],
})

export const TOOL_CALLS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_tool_calls_name_ts ON tool_calls(tool_name, timestamp)',
]
