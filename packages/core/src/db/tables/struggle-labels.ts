import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * One operator-supplied label per session, used to ground-truth the struggle
 * detection engine. Tier 2.5 calibration fits weights and thresholds against
 * these labels — without them every threshold choice stays folklore.
 *
 * One label per session_id (upsert on judgment). No history table for v1; if
 * calibration ever needs to see judgment churn, add a separate audit table.
 */
export const StruggleLabelJudgmentSchema = z.enum([
  'struggle',
  'not-struggle',
  'unclear',
])
export type StruggleLabelJudgment = z.infer<typeof StruggleLabelJudgmentSchema>

export const StruggleLabelRowSchema = z.object({
  session_id: z.string(),
  judgment: StruggleLabelJudgmentSchema,
  judged_at: z.iso.datetime(),
  notes: z.string().nullable(),
})

export type StruggleLabelRow = z.infer<typeof StruggleLabelRowSchema>

export const StruggleLabelRowInsertSchema = createInsertSchema(
  StruggleLabelRowSchema,
)

export const CREATE_STRUGGLE_LABELS_DDL = zodToSqliteDDL({
  table: 'struggle_labels',
  schema: StruggleLabelRowSchema,
  primaryKey: ['session_id'],
})

export const STRUGGLE_LABELS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_struggle_labels_judgment ON struggle_labels(judgment)',
  'CREATE INDEX IF NOT EXISTS idx_struggle_labels_judged_at ON struggle_labels(judged_at)',
]
