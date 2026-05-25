import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { randomUUID } from 'crypto'
import { defineQuery, execWrite } from 'zqlite'
import { config } from '../config'
import {
  CreateScheduleBody,
  ErrorSchema,
  errorMessage,
  nextFireAt,
  OkSchema,
  OpsScheduleRowSchema,
  parseCron,
  PatchScheduleBody,
  ScheduleSchema,
  TaskSchema,
} from '@helios/core'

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
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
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
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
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
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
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
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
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

export function schedulesRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  const findScheduleById = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: OpsScheduleRowSchema,
    sql: 'SELECT * FROM ops_schedules WHERE schedule_id = $id',
  })

  const scheduleExists = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: z.object({ schedule_id: z.string() }),
    sql: 'SELECT schedule_id FROM ops_schedules WHERE schedule_id = $id',
  })

  app.openapi(getSchedules, (context) => {
    let schedules: z.infer<typeof ScheduleSchema>[]
    try {
      schedules = z
        .array(ScheduleSchema)
        .parse(
          db
            .prepare(`SELECT * FROM ops_schedules ORDER BY created_at DESC`)
            .all(),
        )
    } catch (err) {
      return context.json(
        {
          error: `ops_schedules row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ schedules }, 200)
  })

  app.openapi(createSchedule, (context) => {
    const { title, cron, prompt, cwd, model } = context.req.valid('json')
    if (!parseCron(cron))
      return context.json({ error: 'invalid cron — use: M H * * DOW' }, 400)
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
    let created: z.infer<typeof ScheduleSchema>
    try {
      created = ScheduleSchema.parse(
        db
          .prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`)
          .get(scheduleId),
      )
    } catch (err) {
      return context.json(
        {
          error: `ops_schedules row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json(created, 201)
  })

  app.openapi(patchSchedule, (context) => {
    const { id } = context.req.valid('param')
    const existing = findScheduleById.one({ id })
    if (!existing) return context.json({ error: 'not found' }, 404)
    const { title, cron, prompt, cwd, model, enabled } =
      context.req.valid('json')
    if (cron && !parseCron(cron))
      return context.json({ error: 'invalid cron — use: M H * * DOW' }, 400)
    const newCron = cron ?? existing.cron
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_schedules SET title=?,cron=?,prompt=?,cwd=?,model=?,enabled=?,next_fire_at=? WHERE schedule_id=?`,
      ).run(
        title ?? existing.title,
        newCron,
        prompt ?? existing.prompt,
        cwd !== undefined ? cwd : existing.cwd,
        model !== undefined ? model : existing.model,
        enabled !== undefined ? Number(enabled) : existing.enabled,
        nextFireAt(newCron)?.toISOString() ?? null,
        id,
      )
    })
    let updated: z.infer<typeof ScheduleSchema>
    try {
      updated = ScheduleSchema.parse(
        db.prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`).get(id),
      )
    } catch (err) {
      return context.json(
        {
          error: `ops_schedules row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json(updated, 200)
  })

  app.openapi(deleteSchedule, (context) => {
    const { id } = context.req.valid('param')
    if (!scheduleExists.one({ id }))
      return context.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_tasks SET status='cancelled', ended_at=? WHERE schedule_id=? AND status='pending'`,
      ).run(new Date().toISOString(), id)
      db.prepare(`DELETE FROM ops_schedules WHERE schedule_id=?`).run(id)
    })
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(getScheduleRuns, (context) => {
    const { id } = context.req.valid('param')
    const { limit } = context.req.valid('query')
    if (!scheduleExists.one({ id }))
      return context.json({ error: 'not found' }, 404)
    let tasks: z.infer<typeof TaskSchema>[]
    try {
      tasks = z
        .array(TaskSchema)
        .parse(
          db
            .prepare(
              `SELECT * FROM ops_tasks WHERE schedule_id=? ORDER BY created_at DESC LIMIT ?`,
            )
            .all(id, limit),
        )
    } catch (err) {
      return context.json(
        {
          error: `ops_tasks row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ tasks }, 200)
  })

  app.openapi(parseNl, async (context) => {
    const apiKey = config.anthropicApiKey
    if (!apiKey)
      return context.json(
        { error: 'ANTHROPIC_API_KEY not set — cannot use NL parsing' },
        503,
      )

    const { text } = context.req.valid('json')
    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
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
      const data = (await response.json()) as {
        content: Array<{ text: string }>
      }
      const raw = data.content[0]?.text?.trim() ?? '{}'
      const parsed = JSON.parse(
        raw.replace(/^```json\n?/, '').replace(/\n?```$/, ''),
      ) as { cron?: string; description?: string }
      if (!parsed.cron)
        return context.json({ error: 'could not parse schedule' }, 500)
      return context.json(
        { cron: parsed.cron, description: parsed.description ?? text },
        200,
      )
    } catch (error) {
      return context.json({ error: `parse failed: ${error}` }, 500)
    }
  })

  return app
}
