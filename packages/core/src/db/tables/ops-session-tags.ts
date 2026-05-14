import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `ops_session_tags` bridge table. N:N join between
 * `sessions` and `ops_tags`. Composite primary key prevents duplicate
 * assignments; the `idx_ops_session_tags_tag` index supports the
 * "sessions for tag X" reverse lookup driving the sidebar nav.
 */
export const OpsSessionTagRowSchema = z.object({
  session_id: z.string(),
  tag_id: z.string(),
  created_at: z.iso.datetime(),
})

export type OpsSessionTagRow = z.infer<typeof OpsSessionTagRowSchema>

export const OpsSessionTagRowInsertSchema = createInsertSchema(
  OpsSessionTagRowSchema,
)

export const CREATE_OPS_SESSION_TAGS_DDL = zodToSqliteDDL({
  table: 'ops_session_tags',
  schema: OpsSessionTagRowSchema,
  primaryKey: ['session_id', 'tag_id'],
})

export const OPS_SESSION_TAGS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_ops_session_tags_tag ON ops_session_tags(tag_id)',
]
