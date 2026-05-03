import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { execWrite } from '../db'
import { ErrorSchema, SkillSchema } from '../lib/openapi_schemas'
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

export function skillsRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(getSkills, (c) => {
    const { environment, user_invocable } = c.req.valid('query')
    let where = 'WHERE 1=1'
    const args: (string | number | boolean | null)[] = []
    if (environment) {
      where += ' AND environment=?'
      args.push(environment)
    }
    if (user_invocable === '1') {
      where += ' AND user_invocable=1'
    }
    const skills = db
      .prepare(
        `SELECT name, environment, description, path, autonomy_level, user_invocable, script_count, last_modified FROM skills ${where} ORDER BY name`,
      )
      .all(...args) as z.infer<typeof SkillSchema>[]
    return c.json({ skills }, 200)
  })

  app.openapi(postSkillsSync, (c) => c.json({ synced: syncSkills(db) }, 200))

  app.openapi(patchSkillAutonomy, async (c) => {
    const { name } = c.req.valid('param')
    const { autonomy_level } = c.req.valid('json')
    if (!db.prepare('SELECT name FROM skills WHERE name=?').get(name))
      return c.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      db.prepare('UPDATE skills SET autonomy_level=? WHERE name=?').run(
        autonomy_level,
        name,
      )
    })
    return c.json({ updated: true }, 200)
  })

  return app
}
