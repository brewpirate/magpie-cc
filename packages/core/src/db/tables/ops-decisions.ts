import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `ops_decisions` table. Human-in-the-loop approval
 * requests raised by running tasks. Deduplicated on `(session_id, prompt)`.
 */
export const OpsDecisionRowSchema = z.object({
  decision_id: z.string(),
  session_id: z.string(),
  prompt: z.string(),
  status: z.enum(['pending', 'answered', 'dismissed']).default('pending'),
  answer: z.string().nullable(),
  created_at: z.iso.datetime(),
  answered_at: z.iso.datetime().nullable(),
})

export type OpsDecisionRow = z.infer<typeof OpsDecisionRowSchema>

export const OpsDecisionRowInsertSchema =
  createInsertSchema(OpsDecisionRowSchema)
export const OpsDecisionRowUpdateSchema = createUpdateSchema(
  OpsDecisionRowSchema,
).extend({
  decision_id: z.string(),
})

export const CREATE_OPS_DECISIONS_DDL = zodToSqliteDDL({
  table: 'ops_decisions',
  schema: OpsDecisionRowSchema,
  primaryKey: ['decision_id'],
})

export const OPS_DECISIONS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_ops_decisions_status ON ops_decisions(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ops_decisions_session ON ops_decisions(session_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_decisions_dedup ON ops_decisions(session_id, prompt)',
]
