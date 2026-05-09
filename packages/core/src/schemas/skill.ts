import type { z } from 'zod'
import { SkillRowSchema } from '../db/tables/skills'

/**
 * A Claude Code skill registered in the skills directory. Derived directly
 * from {@link SkillRowSchema} — after PR #105's row tightening (path
 * non-null, autonomy_level enum) the row and domain shapes are identical, so
 * no `.omit()` / `.extend()` is needed.
 */
export const SkillSchema = SkillRowSchema
export type Skill = z.infer<typeof SkillSchema>
