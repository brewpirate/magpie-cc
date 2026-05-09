import { z } from 'zod'

/**
 * A Mission Control ops task as stored in the `ops_tasks` table.
 * `consecutive_failures` resets to 0 on success and increments on each
 * failure; the dispatcher uses it to apply exponential back-off.
 */
export const TaskSchema = z.object({
  task_id: z.string(),
  title: z.string().nullable(),
  prompt: z.string(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  schedule_id: z.string().nullable(),
  // Mirror the OpsTaskRowSchema CHECK constraint and the values written by
  // dispatcher/route handlers. `'done'` was a stale entry that never matched
  // production data — see PR #102 critical #5.
  status: z.enum([
    'pending',
    'awaiting_approval',
    'running',
    'completed',
    'failed',
    'cancelled',
  ]),
  session_id: z.string().nullable(),
  consecutive_failures: z.number(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  priority: z.enum(['high', 'medium', 'low']),
  quadrant: z.string().nullable(),
  requires_approval: z.number(),
  risk_level: z.enum(['low', 'medium', 'high']),
  dry_run: z.number(),
  execution_mode: z.enum(['stream', 'classic']),
  assigned_skill: z.string().nullable(),
  approved_at: z.string().nullable(),
  duration_ms: z.number().nullable(),
  output_summary: z.string().nullable(),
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
 * A recurring schedule that fires ops tasks on a cron expression. The
 * `enabled` field is stored as an integer (0/1) in SQLite.
 */
export const ScheduleSchema = z.object({
  schedule_id: z.string(),
  title: z.string(),
  cron: z.string(),
  prompt: z.string(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  enabled: z.number(),
  next_fire_at: z.string().nullable(),
  last_fire_at: z.string().nullable(),
  created_at: z.string(),
})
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
 * Once answered the session unblocks; dismissed decisions are discarded.
 */
export const DecisionSchema = z.object({
  decision_id: z.string(),
  session_id: z.string().nullable(),
  prompt: z.string(),
  status: z.enum(['pending', 'answered', 'dismissed']),
  answer: z.string().nullable(),
  created_at: z.string(),
  answered_at: z.string().nullable(),
  session_title: z.string().nullable(),
})
export type Decision = z.infer<typeof DecisionSchema>

/** Request body for answering a pending decision. */
export const AnswerBody = z.object({ answer: z.string().min(1) })
export type Answer = z.infer<typeof AnswerBody>

/**
 * An inbox message sent by a running Claude session to the operator.
 * `read` is stored as 0/1 in SQLite.
 */
export const InboxMessageSchema = z.object({
  message_id: z.string(),
  session_id: z.string().nullable(),
  body: z.string(),
  read: z.number(),
  created_at: z.string(),
  session_title: z.string().nullable(),
})
export type InboxMessage = z.infer<typeof InboxMessageSchema>
