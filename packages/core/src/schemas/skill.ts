import type { z } from 'zod'
import { SkillRowSchema } from '../db/tables/skills'

/**
 * A Claude Code skill registered in the skills directory. Derived directly
 * from {@link SkillRowSchema} — once the row schema's `path` was tightened
 * to non-null and `autonomy_level` to the enum form, row and domain shapes
 * became identical, so no `.omit()` / `.extend()` is needed.
 */
export const SkillSchema: typeof SkillRowSchema = SkillRowSchema
export type Skill = z.infer<typeof SkillSchema>
