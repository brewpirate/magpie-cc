import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `system_state` table. Key-value store for process-global
 * configuration and state (e.g., last sync time, feature flags).
 */
export const SystemStateRowSchema = z.object({
  key: z.string(),
  value: z.string().nullable(),
  updated_at: z.iso.datetime(),
})

export type SystemStateRow = z.infer<typeof SystemStateRowSchema>

export const SystemStateRowInsertSchema =
  createInsertSchema(SystemStateRowSchema)
export const SystemStateRowUpdateSchema = createUpdateSchema(
  SystemStateRowSchema,
).extend({
  key: z.string(),
})

export const CREATE_SYSTEM_STATE_DDL = zodToSqliteDDL({
  table: 'system_state',
  schema: SystemStateRowSchema,
  primaryKey: ['key'],
})

/**
 * Row schema for the `live_session_state` table. Ephemeral per-session state
 * updated in real time during active sessions (tool currently running, etc.).
 */
export const LiveSessionStateRowSchema = z.object({
  session_id: z.string(),
  state: z.string().nullable(),
  current_tool: z.string().nullable(),
  updated_at: z.iso.datetime(),
})

export type LiveSessionStateRow = z.infer<typeof LiveSessionStateRowSchema>

export const LiveSessionStateRowInsertSchema = createInsertSchema(
  LiveSessionStateRowSchema,
)
export const LiveSessionStateRowUpdateSchema = createUpdateSchema(
  LiveSessionStateRowSchema,
).extend({ session_id: z.string() })

export const CREATE_LIVE_SESSION_STATE_DDL = zodToSqliteDDL({
  table: 'live_session_state',
  schema: LiveSessionStateRowSchema,
  primaryKey: ['session_id'],
})

/**
 * Row schema for the `jsonl_offsets` table. Tracks byte offset and mtime for
 * each JSONL file so incremental parsing resumes where it left off.
 */
export const JsonlOffsetRowSchema = z.object({
  path: z.string(),
  offset: z.number().int(),
  mtime: z.number(),
  session_id: z.string().nullable(),
})

export type JsonlOffsetRow = z.infer<typeof JsonlOffsetRowSchema>

export const JsonlOffsetRowInsertSchema =
  createInsertSchema(JsonlOffsetRowSchema)
export const JsonlOffsetRowUpdateSchema = createUpdateSchema(
  JsonlOffsetRowSchema,
).extend({
  path: z.string(),
})

export const CREATE_JSONL_OFFSETS_DDL = zodToSqliteDDL({
  table: 'jsonl_offsets',
  schema: JsonlOffsetRowSchema,
  primaryKey: ['path'],
})

/**
 * Row schema for the `activities` table. Append-only event log for the
 * activity feed. AUTOINCREMENT primary key; DDL is hand-written.
 */
export const ActivityRowSchema = z.object({
  id: z.number().int().optional(),
  event_type: z.string(),
  detail: z.string().nullable(),
  metadata: z.string().nullable(),
  created_at: z.iso.datetime(),
})

export type ActivityRow = z.infer<typeof ActivityRowSchema>

export const ActivityRowInsertSchema = createInsertSchema(ActivityRowSchema)

/** Hand-written DDL required for `INTEGER PRIMARY KEY AUTOINCREMENT`. */
export const CREATE_ACTIVITIES_DDL = `CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  detail TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL
)`

export const ACTIVITIES_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_activities_event_ts ON activities(event_type, created_at DESC)',
]
