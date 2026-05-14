import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  zodToSqliteDDL,
  zSqliteBool,
} from 'zqlite'

/**
 * Row schema for the `skills` table. One row per Claude Code skill discovered
 * on disk. `user_invocable` is stored as 0/1 INTEGER in SQLite.
 */
export const SkillRowSchema = z.object({
  name: z.string(),
  environment: z.string(),
  description: z.string().nullable(),
  // path is non-null in production (every skill on disk has its directory
  // path captured); the previous z.string().nullable() was over-permissive.
  path: z.string(),
  // Enum constraint matches the SkillSchema API contract and the values
  // sync_skills.ts can ever assign — the previous z.string().default('review')
  // would have silently accepted a stale value if a future writer drifted.
  autonomy_level: z.enum(['auto', 'review', 'manual']).default('review'),
  user_invocable: zSqliteBool(0),
  script_count: z.number().int().default(0),
  last_modified: z.iso.datetime().nullable(),
})

export type SkillRow = z.infer<typeof SkillRowSchema>

export const SkillRowInsertSchema = createInsertSchema(SkillRowSchema)
export const SkillRowUpdateSchema = createUpdateSchema(SkillRowSchema).extend({
  name: z.string(),
})

export const CREATE_SKILLS_DDL = zodToSqliteDDL({
  table: 'skills',
  schema: SkillRowSchema,
  primaryKey: ['name'],
})
