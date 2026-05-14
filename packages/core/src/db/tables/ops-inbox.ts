import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  zodToSqliteDDL,
  zSqliteBool,
} from 'zqlite'

/**
 * Row schema for the `ops_inbox` table. Messages sent by tasks to the operator
 * dashboard. `read` is stored as 0/1 INTEGER in SQLite.
 * Deduplicated on `(session_id, body)`.
 */
export const OpsInboxRowSchema = z.object({
  message_id: z.string(),
  session_id: z.string(),
  body: z.string(),
  read: zSqliteBool(0),
  created_at: z.iso.datetime(),
})

export type OpsInboxRow = z.infer<typeof OpsInboxRowSchema>

export const OpsInboxRowInsertSchema = createInsertSchema(OpsInboxRowSchema)
export const OpsInboxRowUpdateSchema = createUpdateSchema(
  OpsInboxRowSchema,
).extend({
  message_id: z.string(),
})

export const CREATE_OPS_INBOX_DDL = zodToSqliteDDL({
  table: 'ops_inbox',
  schema: OpsInboxRowSchema,
  primaryKey: ['message_id'],
})

export const OPS_INBOX_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_ops_inbox_read ON ops_inbox(read, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ops_inbox_session ON ops_inbox(session_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_inbox_dedup ON ops_inbox(session_id, body)',
]
