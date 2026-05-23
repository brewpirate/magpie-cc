import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Per-signal-fire ground-truth labels — one row per (session, signal kind,
 * anchor event) the operator has judged. Tier 2.5 calibration fits the
 * engine's weights and thresholds against these labels.
 *
 * The granularity is intentional: a session can have 14 stderr-retry fires
 * inside a mix of healthy and stuck work, so labeling at the session level
 * loses the location of each fire. This shape lets the operator say "fire
 * #3 was correctly identifying struggle, but fires #1, #5, #7 were false
 * positives" — exactly what weight calibration needs.
 *
 * `anchor_uuid` is the event uuid the engine emitted for the fire. For
 * session-aggregate signals that fire once per session and don't attach to
 * a specific event (S6 plan-mode-no-exit, S7 task-reminder, S20
 * rare-command), `anchor_uuid` is the empty string so the primary key stays
 * uniform.
 *
 * The composite PK `(session_id, signal_kind, anchor_uuid)` is the
 * load-bearing contract: one judgment per (kind, anchor). The struggle
 * engine collapses duplicate fires to match this shape — see #241 and
 * `computeStruggleScore` in `../../struggle.ts`.
 */
export const SignalLabelJudgmentSchema = z.enum([
  'correct',
  'false-positive',
  'unclear',
])
export type SignalLabelJudgment = z.infer<typeof SignalLabelJudgmentSchema>

export const SignalLabelRowSchema = z.object({
  session_id: z.string(),
  signal_kind: z.string(),
  anchor_uuid: z.string(),
  judgment: SignalLabelJudgmentSchema,
  judged_at: z.iso.datetime(),
  notes: z.string().nullable(),
})

export type SignalLabelRow = z.infer<typeof SignalLabelRowSchema>

export const SignalLabelRowInsertSchema =
  createInsertSchema(SignalLabelRowSchema)

export const CREATE_SIGNAL_LABELS_DDL = zodToSqliteDDL({
  table: 'signal_labels',
  schema: SignalLabelRowSchema,
  primaryKey: ['session_id', 'signal_kind', 'anchor_uuid'],
})

export const SIGNAL_LABELS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_signal_labels_session ON signal_labels(session_id)',
  'CREATE INDEX IF NOT EXISTS idx_signal_labels_kind ON signal_labels(signal_kind)',
  'CREATE INDEX IF NOT EXISTS idx_signal_labels_judgment ON signal_labels(judgment)',
]
