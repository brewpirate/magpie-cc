import {
  ErrorSchema,
  HealthResponseSchema,
  SystemHealthSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'
import { LastOtlpIngestSchema, readLastOtlpIngest } from '../lib/otlp'
import { SyncResultSchema } from '../lib/sync_sessions'

/**
 * Process start time, captured at module load, so `/system/health` can report
 * uptime as `Date.now() - SERVER_STARTED`.
 */
const SERVER_STARTED = Date.now()

/**
 * Response shape for `/system/sync-status` — the last session-sync result and
 * last OTLP ingest result, each nullable until that subsystem has run once.
 */
const SyncStatusResponse = z.object({
  sync: SyncResultSchema.nullable(),
  otlp: LastOtlpIngestSchema.nullable(),
})

/**
 * GET /health — minimal liveness probe returning `{ ok, timestamp }`. Cheap enough
 * to poll frequently; deeper diagnostics live at `/system/health`.
 */
const getHealth = createRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Liveness check',
  responses: {
    200: {
      content: { 'application/json': { schema: HealthResponseSchema } },
      description: 'OK',
    },
  },
})

/**
 * GET /system/health — detailed diagnostics (uptime, RSS memory, last OTEL
 * event / sync heartbeat, OTEL drop count, timezone) for the dashboard status
 * strip and `cc doctor`. Liveness alone is `/health`.
 */
const getSystemHealth = createRoute({
  method: 'get',
  path: '/system/health',
  tags: ['System'],
  summary: 'Detailed system health',
  responses: {
    200: {
      content: { 'application/json': { schema: SystemHealthSchema } },
      description: 'OK',
    },
  },
})

/**
 * GET /system/state — dumps the `system_state` key-value table as a flat
 * record (null values omitted). Used for operator debugging of feature flags
 * and persisted runtime settings.
 */
const getSystemState = createRoute({
  method: 'get',
  path: '/system/state',
  tags: ['System'],
  summary: 'Key-value system state',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.record(z.string(), z.string()) },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /system/sync-status — combined view of the last session-sync result and
 * the last OTLP ingest result, so operators can confirm both background
 * pipelines are healthy. Either field is null until that subsystem first runs.
 */
const getSyncStatus = createRoute({
  method: 'get',
  path: '/system/sync-status',
  tags: ['System'],
  summary: 'Last syncSessions result and last OTLP ingest result',
  responses: {
    200: {
      content: {
        'application/json': { schema: SyncStatusResponse },
      },
      description:
        'Combined view: last sync result and last OTLP ingest result. Either field is null if that subsystem has never run.',
    },
  },
})

/**
 * POST /system/emergency-resume — clears the global emergency-stop flag in
 * `system_state` so the dispatcher resumes spawning tasks. Returns 400 if no
 * stop was in effect.
 */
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

/**
 * HTTP route group for `/api/health` and `/api/system/health` — readiness
 * + OTEL-pipeline diagnostics. Read by the dashboard's status strip and
 * `cc doctor`.
 */
export function healthRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const TimestampRowSchema = z.object({
    timestamp: z.iso.datetime().nullable(),
  })
  const KeyValueRowSchema = z.object({
    key: z.string(),
    value: z.string().nullable(),
  })
  const ValueRowSchema = z.object({ value: z.string().nullable() })

  const findLastOtelEventAt = defineQuery({
    db,
    params: z.object({}),
    result: TimestampRowSchema,
    sql: 'SELECT MAX(received_at) AS timestamp FROM otel_events',
  })

  const findLastSyncHeartbeatAt = defineQuery({
    db,
    params: z.object({}),
    result: TimestampRowSchema,
    sql: "SELECT MAX(created_at) AS timestamp FROM activities WHERE event_type='sync_loop_heartbeat'",
  })

  const listAllSystemState = defineQuery({
    db,
    params: z.object({}),
    result: KeyValueRowSchema,
    sql: 'SELECT key, value FROM system_state',
  })

  const findSystemStateByKey = defineQuery({
    db,
    params: z.object({ key: z.string() }),
    result: ValueRowSchema,
    sql: 'SELECT value FROM system_state WHERE key = $key',
  })

  const clearEmergencyStop = defineWrite({
    db,
    params: z.object({ updated_at: z.iso.datetime() }),
    sql: "UPDATE system_state SET value='0', updated_at=$updated_at WHERE key='emergency_stop'",
  })

  app.openapi(getHealth, (context) =>
    context.json(
      { ok: true as const, timestamp: new Date().toISOString() },
      200,
    ),
  )

  app.openapi(getSystemHealth, (context) => {
    const lastOtel = findLastOtelEventAt.one({})
    const lastSync = findLastSyncHeartbeatAt.one({})
    const memory = process.memoryUsage()
    const lastIngest = readLastOtlpIngest(db)
    return context.json(
      {
        ok: true as const,
        uptime_ms: Date.now() - SERVER_STARTED,
        memory_rss_mb: Math.round(memory.rss / 1024 / 1024),
        otel_last_event_at: lastOtel?.timestamp ?? null,
        sync_last_at: lastSync?.timestamp ?? null,
        otel_drops_total: lastIngest?.dropped_count ?? 0,
        tzname: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      200,
    )
  })

  app.openapi(getSystemState, (context) => {
    const rows = listAllSystemState.all({})
    const state: Record<string, string> = {}
    for (const row of rows) {
      if (row.value !== null) state[row.key] = row.value
    }
    return context.json(state, 200)
  })

  app.openapi(getSyncStatus, (context) => {
    const row = findSystemStateByKey.one({ key: 'last_sync_result' })
    let sync: z.infer<typeof SyncResultSchema> | null = null
    if (row?.value) {
      try {
        const parsed = SyncResultSchema.safeParse(JSON.parse(row.value))
        if (parsed.success) sync = parsed.data
      } catch {
        sync = null
      }
    }
    return context.json({ sync, otlp: readLastOtlpIngest(db) }, 200)
  })

  app.openapi(postEmergencyResume, (context) => {
    const row = findSystemStateByKey.one({ key: 'emergency_stop' })
    if (!row || row.value !== '1')
      return context.json({ error: 'not in emergency stop' }, 400)
    clearEmergencyStop.runInTransaction({
      updated_at: new Date().toISOString(),
    })
    return context.json({ resumed: true }, 200)
  })

  return app
}
