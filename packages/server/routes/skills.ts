import { ErrorSchema, SkillSchema, SkillsResponseSchema } from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import {
  defineDynamicQuery,
  defineQuery,
  defineWrite,
  type SqliteAdapter,
} from 'zqlite'
import { syncSkills } from '../lib/sync_skills'

/**
 * GET /skills — lists the skills registry for the dashboard's Skills page,
 * optionally filtered by environment and/or user-invocable-only. Rows are
 * re-parsed against the strict `SkillSchema` at the response boundary.
 */
const getSkills = createRoute({
  method: 'get',
  path: '/',
  tags: ['Skills'],
  summary: 'List skills registry',
  request: {
    query: z.object({
      environment: z.string().optional(),
      user_invocable: z.enum(['0', '1']).optional(),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: SkillsResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * POST /skills/sync — rescans `~/.claude/` for skill definitions and refreshes
 * the registry to match disk. Returns how many skills were synced.
 */
const postSkillsSync = createRoute({
  method: 'post',
  path: '/sync',
  tags: ['Skills'],
  summary: 'Rescan skills from ~/.claude/',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ synced: z.number() }) },
      },
      description: 'OK',
    },
  },
})

/**
 * PATCH /skills/{name}/autonomy — sets a skill's autonomy level
 * (auto/review/manual), the one mutable field on an otherwise
 * filesystem-derived registry. Returns 404 if the named skill is unknown.
 */
const patchSkillAutonomy = createRoute({
  method: 'patch',
  path: '/{name}/autonomy',
  tags: ['Skills'],
  summary: 'Update skill autonomy level',
  request: {
    params: z.object({ name: z.string() }),
    body: {
      content: {
        'application/json': {
          schema: z.object({
            autonomy_level: z.enum(['auto', 'review', 'manual']),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ updated: z.boolean() }) },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * Row shape projected by the skills-list SELECT. Independent of the API-level
 * `SkillSchema` so the DB boundary can be parsed lazily (nullable fields tolerated
 * here, tightened by `SkillSchema.parse` at the response boundary).
 */
const SkillRowSchema = z.object({
  name: z.string(),
  environment: z.string(),
  description: z.string().nullable(),
  path: z.string(),
  autonomy_level: z.enum(['auto', 'review', 'manual']),
  user_invocable: z.number().int(),
  script_count: z.number().int(),
  last_modified: z.iso.datetime().nullable(),
})

/**
 * HTTP route group for `/api/skills` — Claude Code skills discovered on
 * disk under `~/.claude/skills/` (global) and per-project. Powers the
 * dashboard's Skills page; CRUD-free (the filesystem is the source of truth).
 */
export function skillsRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  // Two optional predicates ("environment", "user-invocable only"). Previously
  // four hand-rolled handles per shape; one composable handle replaces them.
  const SKILLS_LIST_COLUMNS =
    'name, environment, description, path, autonomy_level, user_invocable, script_count, last_modified'

  const listSkills = defineDynamicQuery({
    db,
    params: z.object({ environment: z.string().optional() }),
    result: SkillRowSchema,
    sql: `SELECT ${SKILLS_LIST_COLUMNS} FROM skills`,
    where: {
      environment: 'environment = $environment',
      userInvocable: 'user_invocable = 1',
    },
    order: { name: 'name ASC' },
  })

  const skillExists = defineQuery({
    db,
    params: z.object({ name: z.string() }),
    result: z.object({ name: z.string() }),
    sql: 'SELECT name FROM skills WHERE name = $name',
  })

  const updateSkillAutonomy = defineWrite({
    db,
    params: z.object({
      name: z.string(),
      autonomy_level: z.enum(['auto', 'review', 'manual']),
    }),
    sql: 'UPDATE skills SET autonomy_level = $autonomy_level WHERE name = $name',
  })

  app.openapi(getSkills, (context) => {
    const { environment, user_invocable } = context.req.valid('query')
    const userInvocableOnly = user_invocable === '1'
    const activeWhere: Array<'environment' | 'userInvocable'> = []
    if (environment !== undefined) activeWhere.push('environment')
    if (userInvocableOnly) activeWhere.push('userInvocable')
    const rows = listSkills.all({
      params: { environment },
      where: activeWhere,
      orderBy: 'name',
    })
    // Parse against the API contract (SkillSchema), not the lax row schema —
    // surfaces an autonomy_level outside the enum or a NULL path as a 500
    // rather than silently shipping a contract violation.
    const skills = z.array(SkillSchema).parse(rows)
    return context.json({ skills }, 200)
  })

  app.openapi(postSkillsSync, async (context) =>
    context.json({ synced: await syncSkills(db) }, 200),
  )

  app.openapi(patchSkillAutonomy, (context) => {
    const { name } = context.req.valid('param')
    const { autonomy_level } = context.req.valid('json')
    if (!skillExists.one({ name }))
      return context.json({ error: 'not found' }, 404)
    updateSkillAutonomy.runInTransaction({ name, autonomy_level })
    return context.json({ updated: true }, 200)
  })

  return app
}
