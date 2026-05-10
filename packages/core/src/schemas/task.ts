import { z } from 'zod'
import { OpsDecisionRowSchema } from '../db/tables/ops-decisions'
import { OpsInboxRowSchema } from '../db/tables/ops-inbox'
import { OpsScheduleRowSchema } from '../db/tables/ops-schedules'
import { OpsTaskRowSchema } from '../db/tables/ops-tasks'

/**
 * A Mission Control ops task as exposed by the API. Derived from
 * {@link OpsTaskRowSchema}, with `title` overridden to nullable to preserve
 * the historical API contract — the DDL declares `title NOT NULL` but the
 * route's `title ?? null` insert would fail at SQLITE_CONSTRAINT time.
 * Tightening the contract here (drop the override + tighten the route body
 * + audit dashboard consumers) is tracked in {@link https://github.com/brewpirate/helios/issues/105 #105}.
 */
export const TaskSchema = OpsTaskRowSchema.extend({
  title: z.string().nullable(),
})
export type Task = z.infer<typeof TaskSchema>

/** Request body for creating a new ops task. All scheduling fields optional. */
export const CreateTaskBody = z.object({
  title: z.string().min(1).optional(),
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
export const ScheduleSchema = OpsScheduleRowSchema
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
 * `session_title` (LEFT JOIN against `sessions`) and overriding `session_id`
 * to nullable to preserve the historical contract — the row schema requires
 * it (DDL `NOT NULL`) but downstream consumers may rely on the null
 * possibility. Tightening tracked in {@link https://github.com/brewpirate/helios/issues/105 #105}.
 */
export const DecisionSchema = OpsDecisionRowSchema.extend({
  session_id: z.string().nullable(),
  session_title: z.string().nullable(),
})
export type Decision = z.infer<typeof DecisionSchema>

/** Request body for answering a pending decision. */
export const AnswerBody = z.object({ answer: z.string().min(1) })
export type Answer = z.infer<typeof AnswerBody>

/**
 * An inbox message sent by a running Claude session to the operator. Derived
 * from {@link OpsInboxRowSchema} with synthesised `session_title` and
 * preserved-nullable `session_id`. `read` is stored as 0/1 in SQLite.
 */
export const InboxMessageSchema = OpsInboxRowSchema.extend({
  session_id: z.string().nullable(),
  session_title: z.string().nullable(),
})
export type InboxMessage = z.infer<typeof InboxMessageSchema>
