import { z } from 'zod'
import { OpsDecisionRowSchema } from '../db/tables/ops-decisions'
import { OpsInboxRowSchema } from '../db/tables/ops-inbox'
import { OpsScheduleRowSchema } from '../db/tables/ops-schedules'
import { OpsTaskRowSchema } from '../db/tables/ops-tasks'

/**
 * A Mission Control ops task as exposed by the API. Derived directly from
 * {@link OpsTaskRowSchema} — the response shape is the full row.
 *
 * `consecutive_failures` resets to 0 on success and increments on each
 * failure; the dispatcher uses it to apply exponential back-off.
 */
export const TaskSchema: typeof OpsTaskRowSchema = OpsTaskRowSchema
export type Task = z.infer<typeof TaskSchema>

/**
 * Request body for creating a new ops task. `title` is required to match the
 * `ops_tasks.title NOT NULL` DDL constraint — a missing title would have
 * failed at SQLITE_CONSTRAINT time downstream.
 */
export const CreateTaskBody = z.object({
  title: z.string().min(1),
  prompt: z.string().min(1),
  cwd: z.string().optional(),
  model: z.string().optional(),
  priority: z.enum(['high', 'medium', 'low']).optional(),
  quadrant: z.string().optional(),
  requires_approval: z.boolean().optional(),
  risk_level: z.enum(['low', 'medium', 'high']).optional(),
  dry_run: z.boolean().optional(),
  execution_mode: z.enum(['stream', 'classic']).optional(),
  assigned_skill: z.string().optional(),
})
export type CreateTask = z.infer<typeof CreateTaskBody>

/**
 * A recurring schedule that fires ops tasks on a cron expression. Derived
 * directly from {@link OpsScheduleRowSchema} — the response surface is the
 * full row. The `enabled` field is stored as an integer (0/1) in SQLite.
 */
export const ScheduleSchema: typeof OpsScheduleRowSchema = OpsScheduleRowSchema
export type Schedule = z.infer<typeof ScheduleSchema>

/** Request body for creating a new cron schedule. */
export const CreateScheduleBody = z.object({
  title: z.string().min(1),
  cron: z.string().min(1),
  prompt: z.string().min(1),
  cwd: z.string().optional(),
  model: z.string().optional(),
})
export type CreateSchedule = z.infer<typeof CreateScheduleBody>

/** Partial update body for a schedule — all fields optional. */
export const PatchScheduleBody = z.object({
  title: z.string().min(1).optional(),
  cron: z.string().min(1).optional(),
  prompt: z.string().min(1).optional(),
  cwd: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
})
export type PatchSchedule = z.infer<typeof PatchScheduleBody>

/**
 * A decision record awaiting human approval for a running Claude session.
 * Derived from {@link OpsDecisionRowSchema} by adding a synthesised
 * `session_title` (LEFT JOIN against `sessions`). `session_id` is non-null
 * per the DDL — every decision is raised by a running session.
 */
export const DecisionSchema = OpsDecisionRowSchema.extend({
  session_title: z.string().nullable(),
})
export type Decision = z.infer<typeof DecisionSchema>

/** Request body for answering a pending decision. */
export const AnswerBody = z.object({ answer: z.string().min(1) })
export type Answer = z.infer<typeof AnswerBody>

/**
 * An inbox message sent by a running Claude session to the operator. Derived
 * from {@link OpsInboxRowSchema} with synthesised `session_title` from a
 * LEFT JOIN against `sessions`. `session_id` is non-null per the DDL —
 * messages always carry a session attribution. `read` is stored as 0/1 in
 * SQLite.
 */
export const InboxMessageSchema = OpsInboxRowSchema.extend({
  session_title: z.string().nullable(),
})
export type InboxMessage = z.infer<typeof InboxMessageSchema>
