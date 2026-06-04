import { z } from 'zod'
import {
  SignalLabelJudgmentSchema,
  SignalLabelRowSchema,
} from '../db/tables/signal-labels'
import { StruggleEvidenceSchema } from '../struggle'

/**
 * An operator-supplied ground-truth label for a single struggle-signal fire,
 * keyed by (`session_id`, `signal_kind`, `anchor_uuid`). Persisted so the
 * detector's weights can be recalibrated against human judgments.
 *
 * This is exactly the persisted row, so it derives from
 * {@link SignalLabelRowSchema} rather than re-listing the columns by hand —
 * a new label column then surfaces at this API schema automatically (per
 * zod-schemas.md "derive, don't parallel-declare").
 */
export const SignalLabelSchema: typeof SignalLabelRowSchema =
  SignalLabelRowSchema
export type SignalLabel = z.infer<typeof SignalLabelSchema>

/**
 * A single struggle-signal fire with its evidence and any operator label.
 * Returned by `GET /api/triage/sessions/:id/signals`. `evidence` is the
 * {@link StruggleEvidenceSchema} union — the detector emits exactly these
 * shapes, so the route can validate against it rather than passing `unknown`.
 */
export const SignalFireSchema = z.object({
  kind: z.string(),
  anchor_uuid: z.string(),
  evidence: StruggleEvidenceSchema,
  ts_ms: z.number().nullable(),
  judgment: SignalLabelJudgmentSchema.nullable(),
})
export type SignalFire = z.infer<typeof SignalFireSchema>

/** Response of `GET /api/triage/sessions/:id/signals` — all fires for a session. */
export const SessionSignalsResponseSchema = z.object({
  session_id: z.string(),
  signals: z.array(SignalFireSchema),
})
export type SessionSignalsResponse = z.infer<
  typeof SessionSignalsResponseSchema
>

/**
 * One ranked session in the triage feed — its struggle score plus a per-kind
 * fire breakdown. `score_per_hour` normalizes score by session duration so
 * short intense sessions rank fairly against long ones.
 */
export const TriageSessionSchema = z.object({
  session_id: z.string(),
  cwd: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  score: z.number(),
  score_per_hour: z.number(),
  by_kind: z.object({
    'duplicate-tool': z.number(),
    'output-collapse': z.number(),
    'stderr-retry': z.number(),
    'thinking-spike': z.number(),
    'time-gap': z.number(),
    'plan-mode-no-exit': z.number(),
    'task-reminder': z.number(),
    'rare-command': z.number(),
  }),
})
export type TriageSession = z.infer<typeof TriageSessionSchema>

/** Response of `GET /api/triage/sessions` — ranked sessions + scan count. */
export const TriageResponseSchema = z.object({
  sessions: z.array(TriageSessionSchema),
  scanned: z.number(),
})
export type TriageResponse = z.infer<typeof TriageResponseSchema>
