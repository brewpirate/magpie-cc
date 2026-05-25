import type { Database } from 'bun:sqlite'
import { ErrorSchema, SkillSchema } from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, execWrite } from 'zqlite'
import { syncSkills } from '../lib/sync_skills'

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
        'application/json': {
          schema: z.object({ skills: z.array(SkillSchema) }),
        },
      },
      description: 'OK',
    },
  },
})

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

export function skillsRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  // The skills list filter is dynamic (two optional predicates compose into
  // four shapes), so we keep raw SQL and validate the row shape via
  // SkillRowSchema rather than juggling four defineQuery handles.
  const SKILLS_LIST_COLUMNS =
    'name, environment, description, path, autonomy_level, user_invocable, script_count, last_modified'

  const skillExists = defineQuery({
    db,
    params: z.object({ name: z.string() }),
    result: z.object({ name: z.string() }),
    sql: 'SELECT name FROM skills WHERE name = $name',
  })

  const updateSkillAutonomy = defineQuery({
    db,
    params: z.object({
      name: z.string(),
      autonomy_level: z.enum(['auto', 'review', 'manual']),
    }),
    result: z.object({}),
    sql: 'UPDATE skills SET autonomy_level = $autonomy_level WHERE name = $name',
  })

  app.openapi(getSkills, (context) => {
    const { environment, user_invocable } = context.req.valid('query')
    let where = 'WHERE 1=1'
    const args: (string | number | boolean | null)[] = []
    if (environment) {
      where += ' AND environment=?'
      args.push(environment)
    }
    if (user_invocable === '1') {
      where += ' AND user_invocable=1'
    }
    const rows = db
      .prepare(
        `SELECT ${SKILLS_LIST_COLUMNS} FROM skills ${where} ORDER BY name`,
      )
      .all(...args)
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
    execWrite(db, () => {
      updateSkillAutonomy.run({ name, autonomy_level })
    })
    return context.json({ updated: true }, 200)
  })

  return app
}
