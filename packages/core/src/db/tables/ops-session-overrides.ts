import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `ops_session_overrides` table. Stores user-supplied
 * overrides for session metadata that would otherwise be clobbered by JSONL
 * sync (`sync_sessions.ts` upserts `sessions.title` whenever the JSONL
 * `ai-title` event fires). The override table is read-only from the sync
 * path — only API handlers write here — so user titles survive arbitrary
 * resyncs.
 *
 * Schema is intentionally narrow: one row per session, one column for the
 * user-supplied title today. Future overrideable fields land here as new
 * columns rather than as additional tables.
 */
export const OpsSessionOverrideRowSchema = z.object({
  session_id: z.string(),
  user_title: z.string().nullable(),
  updated_at: z.iso.datetime(),
})

export type OpsSessionOverrideRow = z.infer<typeof OpsSessionOverrideRowSchema>

export const OpsSessionOverrideRowInsertSchema = createInsertSchema(
  OpsSessionOverrideRowSchema,
)
export const OpsSessionOverrideRowUpdateSchema = createUpdateSchema(
  OpsSessionOverrideRowSchema,
).extend({
  session_id: z.string(),
})

export const CREATE_OPS_SESSION_OVERRIDES_DDL = zodToSqliteDDL({
  table: 'ops_session_overrides',
  schema: OpsSessionOverrideRowSchema,
  primaryKey: ['session_id'],
})
