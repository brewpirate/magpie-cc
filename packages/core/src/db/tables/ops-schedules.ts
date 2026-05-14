import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  zodToSqliteDDL,
  zSqliteBool,
} from 'zqlite'

/**
 * Row schema for the `ops_schedules` table. Cron-driven task schedules —
 * `enabled` is stored as 0/1 INTEGER in SQLite.
 */
export const OpsScheduleRowSchema = z.object({
  schedule_id: z.string(),
  title: z.string(),
  cron: z.string(),
  prompt: z.string(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  enabled: zSqliteBool(1),
  next_fire_at: z.iso.datetime().nullable(),
  last_fire_at: z.iso.datetime().nullable(),
  created_at: z.iso.datetime(),
})

export type OpsScheduleRow = z.infer<typeof OpsScheduleRowSchema>

export const OpsScheduleRowInsertSchema =
  createInsertSchema(OpsScheduleRowSchema)
export const OpsScheduleRowUpdateSchema = createUpdateSchema(
  OpsScheduleRowSchema,
).extend({
  schedule_id: z.string(),
})

export const CREATE_OPS_SCHEDULES_DDL = zodToSqliteDDL({
  table: 'ops_schedules',
  schema: OpsScheduleRowSchema,
  primaryKey: ['schedule_id'],
})
