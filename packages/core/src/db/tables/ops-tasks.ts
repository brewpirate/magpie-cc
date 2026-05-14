import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  zodToSqliteDDL,
  zSqliteBool,
} from 'zqlite'

/**
 * Row schema for the `ops_tasks` table. Mission Control task queue — each row
 * is a unit of work dispatched to a Claude Code subprocess. Boolean columns
 * (`requires_approval`, `dry_run`) are stored as 0/1 INTEGER in SQLite.
 */
export const OpsTaskRowSchema = z.object({
  task_id: z.string(),
  title: z.string(),
  prompt: z.string(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  schedule_id: z.string().nullable(),
  status: z
    .enum([
      'pending',
      'awaiting_approval',
      'running',
      'completed',
      'failed',
      'cancelled',
    ])
    .default('pending'),
  session_id: z.string().nullable(),
  consecutive_failures: z.number().int().default(0),
  created_at: z.iso.datetime(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  quadrant: z.string().nullable(),
  requires_approval: zSqliteBool(0),
  risk_level: z.enum(['low', 'medium', 'high']).default('low'),
  dry_run: zSqliteBool(0),
  execution_mode: z.enum(['stream', 'classic']).default('stream'),
  assigned_skill: z.string().nullable(),
  approved_at: z.iso.datetime().nullable(),
  duration_ms: z.number().int().nullable(),
  output_summary: z.string().nullable(),
})

export type OpsTaskRow = z.infer<typeof OpsTaskRowSchema>

export const OpsTaskRowInsertSchema = createInsertSchema(OpsTaskRowSchema)
export const OpsTaskRowUpdateSchema = createUpdateSchema(
  OpsTaskRowSchema,
).extend({
  task_id: z.string(),
})

export const CREATE_OPS_TASKS_DDL = zodToSqliteDDL({
  table: 'ops_tasks',
  schema: OpsTaskRowSchema,
  primaryKey: ['task_id'],
})

export const OPS_TASKS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_ops_tasks_status ON ops_tasks(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ops_tasks_schedule ON ops_tasks(schedule_id)',
]
