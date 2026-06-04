import {
  CreateScheduleBody,
  ErrorSchema,
  errorMessage,
  nextFireAt,
  nowIso,
  OkSchema,
  OpsScheduleRowSchema,
  PatchScheduleBody,
  parseCron,
  randomUUIDv7,
  ScheduleSchema,
  TaskSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'
import { config } from '../config'
import {
  type AnthropicClient,
  ANTHROPIC_MESSAGES_URL,
  ANTHROPIC_VERSION_HEADER,
} from '../lib/anthropic/client'

/** Path-param shape (`:id`) shared by the per-schedule routes (patch, delete, runs). */
const ScheduleIdParam = z.object({ id: z.string() })

/** GET / — lists every cron schedule for the dashboard's Schedules panel. */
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

/**
 * POST / — creates a cron-driven schedule. Validates the cron expression and
 * computes its first fire time before inserting; the scheduler loop picks the
 * row up from there. 400 on an invalid cron expression.
 */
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

/**
 * PATCH /{id} — partially updates a schedule (title, cron, prompt, cwd, model,
 * enabled). When the cron changes it's re-validated and the next fire time is
 * recomputed. 400 on an invalid cron, 404 if the schedule doesn't exist.
 */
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

/**
 * DELETE /{id} — removes a schedule and, in the same transaction, cancels any
 * still-pending tasks it had already materialized so deletion doesn't leave
 * orphaned runs queued. 404 if the schedule doesn't exist.
 */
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

/**
 * GET /{id}/runs — returns the most recent tasks materialized from this
 * schedule (newest first, capped by `?limit`), so the dashboard can show a
 * schedule's run history. 404 if the schedule doesn't exist.
 */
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

/**
 * POST /parse-nl — converts a natural-language schedule description (e.g.
 * "every weekday at 9am") into a cron expression by asking Haiku. Lets the
 * dashboard's schedule editor accept plain English instead of cron syntax.
 * 503 when no ANTHROPIC_API_KEY is configured.
 */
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
    429: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Rate limited — too many Anthropic calls',
    },
  },
})

/**
 * HTTP route group for cron-driven task schedules. Backed by `ops_schedules`;
 * `lib/scheduler.ts` polls these rows and materializes tasks via the
 * dispatcher when their next fire time elapses.
 */
export function schedulesRouter(
  db: SqliteAdapter,
  anthropic: AnthropicClient,
): OpenAPIHono {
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

  const listAllSchedules = defineQuery({
    db,
    params: z.object({}),
    result: ScheduleSchema,
    sql: 'SELECT * FROM ops_schedules ORDER BY created_at DESC',
  })

  // Insert binds every `ops_schedules` column except the two the INSERT does
  // not set: `enabled` (defaulted by the table) and `last_fire_at` (NULL until
  // the first run). Derived from {@link OpsScheduleRowSchema} via `.omit(...)`
  // so the params stay in lockstep with the table shape per zod-schemas.md.
  const InsertScheduleParamsSchema = OpsScheduleRowSchema.omit({
    enabled: true,
    last_fire_at: true,
  })

  const insertSchedule = defineWrite({
    db,
    params: InsertScheduleParamsSchema,
    sql: `INSERT INTO ops_schedules (
            schedule_id, title, cron, prompt, cwd, model, enabled, next_fire_at, created_at
          ) VALUES (
            $schedule_id, $title, $cron, $prompt, $cwd, $model, 1, $next_fire_at, $created_at
          )`,
  })

  const UpdateScheduleParamsSchema = z.object({
    title: z.string(),
    cron: z.string(),
    prompt: z.string(),
    cwd: z.string().nullable(),
    model: z.string().nullable(),
    enabled: z.number(),
    next_fire_at: z.iso.datetime().nullable(),
    schedule_id: z.string(),
  })

  const updateSchedule = defineWrite({
    db,
    params: UpdateScheduleParamsSchema,
    sql: `UPDATE ops_schedules
          SET title=$title, cron=$cron, prompt=$prompt, cwd=$cwd, model=$model,
              enabled=$enabled, next_fire_at=$next_fire_at
          WHERE schedule_id=$schedule_id`,
  })

  const cancelPendingTasksForSchedule = defineWrite({
    db,
    params: z.object({
      ended_at: z.iso.datetime(),
      schedule_id: z.string(),
    }),
    sql: `UPDATE ops_tasks SET status='cancelled', ended_at=$ended_at
          WHERE schedule_id=$schedule_id AND status='pending'`,
  })

  const deleteScheduleRow = defineWrite({
    db,
    params: z.object({ schedule_id: z.string() }),
    sql: 'DELETE FROM ops_schedules WHERE schedule_id=$schedule_id',
  })

  const listScheduleRuns = defineQuery({
    db,
    params: z.object({
      schedule_id: z.string(),
      limit: z.number().int(),
    }),
    result: TaskSchema,
    sql: `SELECT * FROM ops_tasks WHERE schedule_id=$schedule_id
          ORDER BY created_at DESC LIMIT $limit`,
  })

  app.openapi(getSchedules, (context) => {
    let schedules: z.infer<typeof ScheduleSchema>[]
    try {
      schedules = listAllSchedules.all({})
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
    const scheduleId = randomUUIDv7()
    insertSchedule.runInTransaction({
      schedule_id: scheduleId,
      title,
      cron,
      prompt,
      cwd: cwd ?? null,
      model: model ?? null,
      next_fire_at: nextFireAt(cron)?.toISOString() ?? null,
      created_at: nowIso(),
    })
    // findScheduleById returns the row through OpsScheduleRowSchema, but the
    // API contract is ScheduleSchema — re-parse so the API boundary catches
    // any drift between the two shapes (same pattern as the original code).
    let created: z.infer<typeof ScheduleSchema>
    try {
      created = ScheduleSchema.parse(findScheduleById.one({ id: scheduleId }))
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
    updateSchedule.runInTransaction({
      title: title ?? existing.title,
      cron: newCron,
      prompt: prompt ?? existing.prompt,
      cwd: cwd !== undefined ? cwd : existing.cwd,
      model: model !== undefined ? model : existing.model,
      enabled: enabled !== undefined ? Number(enabled) : existing.enabled,
      next_fire_at: nextFireAt(newCron)?.toISOString() ?? null,
      schedule_id: id,
    })
    let updated: z.infer<typeof ScheduleSchema>
    try {
      updated = ScheduleSchema.parse(findScheduleById.one({ id }))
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
      cancelPendingTasksForSchedule.run({
        ended_at: nowIso(),
        schedule_id: id,
      })
      deleteScheduleRow.run({ schedule_id: id })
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
      tasks = listScheduleRuns.all({ schedule_id: id, limit })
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
      const credentialKey = Bun.hash(apiKey).toString()
      const outcome = await anthropic.fetch({
        credentialKey,
        // De-dupe identical prompts so a double-click or retry on the same text
        // collapses into one upstream call.
        dedupeKey: `messages:${Bun.hash(`${apiKey}:${text}`).toString()}`,
        url: ANTHROPIC_MESSAGES_URL,
        init: {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': ANTHROPIC_VERSION_HEADER,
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
        },
      })
      if (outcome.kind === 'rate_limited') {
        const retrySeconds = Math.ceil(outcome.retryAfterMs / 1000)
        return context.json(
          { error: `Rate limited — retry in ${retrySeconds}s` },
          429,
        )
      }
      if (outcome.kind === 'error') {
        return context.json({ error: 'parse failed: upstream error' }, 500)
      }
      const data = (await outcome.response.json()) as {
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
