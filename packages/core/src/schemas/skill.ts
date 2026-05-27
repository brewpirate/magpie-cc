import { z } from 'zod'
import { SkillRowSchema } from '../db/tables/skills'

/**
 * A Claude Code skill registered in the skills directory. Derived directly
 * from {@link SkillRowSchema} — once the row schema's `path` was tightened
 * to non-null and `autonomy_level` to the enum form, row and domain shapes
 * became identical, so no `.omit()` / `.extend()` is needed.
 */
export const SkillSchema: typeof SkillRowSchema = SkillRowSchema
export type Skill = z.infer<typeof SkillSchema>

/** Response of `/api/skills` — list of registered skills, optionally filtered. */
export const SkillsResponseSchema = z.object({
  skills: z.array(SkillSchema),
})
export type SkillsResponse = z.infer<typeof SkillsResponseSchema>
