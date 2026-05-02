import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { randomUUID } from 'crypto'
import { execWrite } from '../db'
import {
  CreateScheduleBody,
  ErrorSchema,
  OkSchema,
  PatchScheduleBody,
  ScheduleSchema,
  TaskSchema,
} from '../lib/openapi_schemas'
import { nextFireAt, parseCron } from '../lib/scheduler'

const ScheduleIdParam = z.object({ id: z.string() })

const getSchedules = createRoute({
  method: 'get',
  path: '/',
  tags: ['Schedules'],
  summary: 'List all schedules',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ schedules: z.array(ScheduleSchema) }),
        },
      },
      description: 'OK',
    },
  },
})

const createSchedule = createRoute({
  method: 'post',
  path: '/',
  tags: ['Schedules'],
  summary: 'Create a cron schedule',
  request: {
    body: {
      content: { 'application/json': { schema: CreateScheduleBody } },
      required: true,
    },
  },
  responses: {
    201: {
      content: { 'application/json': { schema: ScheduleSchema } },
      description: 'Created',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Validation or cron error',
    },
  },
})

const patchSchedule = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Schedules'],
  summary: 'Update a schedule',
  request: {
    params: ScheduleIdParam,
    body: {
      content: { 'application/json': { schema: PatchScheduleBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ScheduleSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Validation error',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const deleteSchedule = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Schedules'],
  summary: 'Delete a schedule and cancel its pending tasks',
  request: { params: ScheduleIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const getScheduleRuns = createRoute({
  method: 'get',
  path: '/{id}/runs',
  tags: ['Schedules'],
  summary: 'Last N tasks materialized from this schedule',
  request: {
    params: ScheduleIdParam,
    query: z.object({
      limit: z.coerce.number().min(1).max(50).optional().default(10),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ tasks: z.array(TaskSchema) }),
        },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const parseNl = createRoute({
  method: 'post',
  path: '/parse-nl',
  tags: ['Schedules'],
  summary: 'Convert natural language to cron expression via Haiku',
  request: {
    body: {
      content: {
        'application/json': { schema: z.object({ text: z.string().min(1) }) },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ cron: z.string(), description: z.string() }),
        },
      },
      description: 'OK',
    },
    503: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'ANTHROPIC_API_KEY not set',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Parse error',
    },
  },
})

export function schedulesRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(getSchedules, (c) => {
    const schedules = db
      .prepare(`SELECT * FROM ops_schedules ORDER BY created_at DESC`)
      .all() as z.infer<typeof ScheduleSchema>[]
    return c.json({ schedules }, 200)
  })

  app.openapi(createSchedule, async (c) => {
    const { title, cron, prompt, cwd, model } = c.req.valid('json')
    if (!parseCron(cron))
      return c.json({ error: 'invalid cron — use: M H * * DOW' }, 400)
    const scheduleId = randomUUID()
    const now = new Date().toISOString()
    const next = nextFireAt(cron)?.toISOString() ?? null
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO ops_schedules (schedule_id, title, cron, prompt, cwd, model, enabled, next_fire_at, created_at) VALUES (?,?,?,?,?,?,1,?,?)`,
      ).run(
        scheduleId,
        title,
        cron,
        prompt,
        cwd ?? null,
        model ?? null,
        next,
        now,
      )
    })
    return c.json(
      db
        .prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`)
        .get(scheduleId) as z.infer<typeof ScheduleSchema>,
      201,
    )
  })

  app.openapi(patchSchedule, async (c) => {
    const { id } = c.req.valid('param')
    const existing = db
      .prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`)
      .get(id) as Record<string, unknown> | undefined
    if (!existing) return c.json({ error: 'not found' }, 404)
    const { title, cron, prompt, cwd, model, enabled } = c.req.valid('json')
    if (cron && !parseCron(cron))
      return c.json({ error: 'invalid cron — use: M H * * DOW' }, 400)
    const newCron = cron ?? (existing.cron as string)
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_schedules SET title=?,cron=?,prompt=?,cwd=?,model=?,enabled=?,next_fire_at=? WHERE schedule_id=?`,
      ).run(
        title ?? (existing.title as string),
        newCron,
        prompt ?? (existing.prompt as string),
        cwd !== undefined ? cwd : (existing.cwd as string | null),
        model !== undefined ? model : (existing.model as string | null),
        enabled !== undefined
          ? enabled
            ? 1
            : 0
          : (existing.enabled as number),
        nextFireAt(newCron)?.toISOString() ?? null,
        id,
      )
    })
    return c.json(
      db
        .prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`)
        .get(id) as z.infer<typeof ScheduleSchema>,
      200,
    )
  })

  app.openapi(deleteSchedule, (c) => {
    const { id } = c.req.valid('param')
    if (!db.prepare(`SELECT 1 FROM ops_schedules WHERE schedule_id=?`).get(id))
      return c.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_tasks SET status='cancelled', ended_at=? WHERE schedule_id=? AND status='pending'`,
      ).run(new Date().toISOString(), id)
      db.prepare(`DELETE FROM ops_schedules WHERE schedule_id=?`).run(id)
    })
    return c.json({ ok: true as const }, 200)
  })

  app.openapi(getScheduleRuns, (c) => {
    const { id } = c.req.valid('param')
    const { limit } = c.req.valid('query')
    if (!db.prepare(`SELECT 1 FROM ops_schedules WHERE schedule_id=?`).get(id))
      return c.json({ error: 'not found' }, 404)
    const tasks = db
      .prepare(
        `SELECT * FROM ops_tasks WHERE schedule_id=? ORDER BY created_at DESC LIMIT ?`,
      )
      .all(id, limit) as z.infer<typeof TaskSchema>[]
    return c.json({ tasks }, 200)
  })

  app.openapi(parseNl, async (c) => {
    const apiKey = process.env.ANTHROPIC_API_KEY
    if (!apiKey)
      return c.json(
        { error: 'ANTHROPIC_API_KEY not set — cannot use NL parsing' },
        503,
      )

    const { text } = c.req.valid('json')
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 100,
          messages: [
            {
              role: 'user',
              content: `Convert this schedule description to a cron expression. Reply with JSON only: {"cron": "M H * * DOW", "description": "human-readable"}\n\nSchedule: ${text}`,
            },
          ],
        }),
      })
      const data = (await res.json()) as { content: Array<{ text: string }> }
      const raw = data.content[0]?.text?.trim() ?? '{}'
      const parsed = JSON.parse(
        raw.replace(/^```json\n?/, '').replace(/\n?```$/, ''),
      ) as { cron?: string; description?: string }
      if (!parsed.cron)
        return c.json({ error: 'could not parse schedule' }, 500)
      return c.json(
        { cron: parsed.cron, description: parsed.description ?? text },
        200,
      )
    } catch (e) {
      return c.json({ error: `parse failed: ${e}` }, 500)
    }
  })

  return app
}
