import { z } from 'zod'

/**
 * A Claude Code skill registered in the skills directory. `autonomy_level`
 * controls whether Claude runs the skill automatically, asks for review, or
 * requires manual invocation.
 */
export const SkillSchema = z.object({
  name: z.string(),
  environment: z.string(),
  description: z.string().nullable(),
  path: z.string(),
  autonomy_level: z.enum(['auto', 'review', 'manual']),
  user_invocable: z.number(),
  script_count: z.number(),
  last_modified: z.string().nullable(),
})
export type Skill = z.infer<typeof SkillSchema>
