import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { ErrorSchema } from '../lib/openapi_schemas'
import { otelDropsTotal } from '../lib/otlp'

const SERVER_STARTED = Date.now()

const HealthResponse = z.object({ ok: z.boolean(), ts: z.string() })

const SystemHealthResponse = z.object({
  ok: z.boolean(),
  uptime_ms: z.number(),
  memory_rss_mb: z.number(),
  otel_last_event_at: z.string().nullable(),
  sync_last_at: z.string().nullable(),
  otel_drops_total: z.number(),
  tzname: z.string(),
  telegram_enabled: z.boolean(),
  telegram_last_seen: z.string().nullable(),
})

const getHealth = createRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Liveness check',
  responses: {
    200: {
      content: { 'application/json': { schema: HealthResponse } },
      description: 'OK',
    },
  },
})

const getSystemHealth = createRoute({
  method: 'get',
  path: '/system/health',
  tags: ['System'],
  summary: 'Detailed system health',
  responses: {
    200: {
      content: { 'application/json': { schema: SystemHealthResponse } },
      description: 'OK',
    },
  },
})

const getSystemState = createRoute({
  method: 'get',
  path: '/system/state',
  tags: ['System'],
  summary: 'Key-value system state',
  responses: {
    200: {
      content: { 'application/json': { schema: z.record(z.string()) } },
      description: 'OK',
    },
  },
})

const postEmergencyResume = createRoute({
  method: 'post',
  path: '/system/emergency-resume',
  tags: ['System'],
  summary: 'Clear emergency stop flag',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ resumed: z.boolean() }) },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not stopped',
    },
  },
})

export function healthRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(getHealth, (c) =>
    c.json({ ok: true as const, ts: new Date().toISOString() }, 200),
  )

  app.openapi(getSystemHealth, (c) => {
    const lastOtel = db
      .prepare('SELECT MAX(received_at) AS ts FROM otel_events')
      .get() as { ts: string | null }
    const lastSync = db
      .prepare(
        "SELECT MAX(created_at) AS ts FROM activities WHERE event_type='sync_loop_heartbeat'",
      )
      .get() as { ts: string | null }
    const mem = process.memoryUsage()
    return c.json(
      {
        ok: true as const,
        uptime_ms: Date.now() - SERVER_STARTED,
        memory_rss_mb: Math.round(mem.rss / 1024 / 1024),
        otel_last_event_at: lastOtel.ts,
        sync_last_at: lastSync.ts,
        otel_drops_total: otelDropsTotal,
        tzname: Intl.DateTimeFormat().resolvedOptions().timeZone,
        telegram_enabled: !!(
          process.env.TELEGRAM_BOT_TOKEN &&
          db.prepare(`SELECT 1 FROM telegram_state WHERE key='chat_id'`).get()
        ),
        telegram_last_seen:
          (
            db
              .prepare(`SELECT value FROM telegram_state WHERE key='last_seen'`)
              .get() as { value: string } | null
          )?.value ?? null,
      },
      200,
    )
  })

  app.openapi(getSystemState, (c) => {
    const rows = db
      .prepare('SELECT key, value FROM system_state')
      .all() as Array<{ key: string; value: string }>
    const state: Record<string, string> = {}
    for (const r of rows) state[r.key] = r.value
    return c.json(state, 200)
  })

  app.openapi(postEmergencyResume, (c) => {
    const row = db
      .prepare(`SELECT value FROM system_state WHERE key='emergency_stop'`)
      .get() as { value: string } | null
    if (!row || row.value !== '1')
      return c.json({ error: 'not in emergency stop' }, 400)
    db.prepare(
      `UPDATE system_state SET value='0', updated_at=? WHERE key='emergency_stop'`,
    ).run(new Date().toISOString())
    return c.json({ resumed: true }, 200)
  })

  return app
}
