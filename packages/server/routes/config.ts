import {
  ErrorSchema,
  LoggingConfigBodySchema,
  LoggingConfigSchema,
  OpsConfigBodySchema,
  OpsConfigSchema,
  TerminalConfigBodySchema,
  TerminalConfigResponseSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { SqliteAdapter } from 'zqlite'
import type { OpsConfigStore } from '../lib/config/ops-config'
import {
  LOG_DEBUG_ENABLED_KEY,
  LOG_FILE_PATH_KEY,
  readLogDebugEnabled,
  readLogFilePath,
} from '../lib/logging-config'
import {
  readSystemStateValue,
  writeSystemStateValue,
} from '../lib/system-state'
import { getTotpSecret } from '../lib/totp'

/** `system_state` key under which the TOTP session duration (minutes) is stored. */
const TOTP_SESSION_DURATION_KEY = 'terminal_totp_session_duration_minutes'

/** `system_state` key under which the allowed CORS origins are stored. */
const CORS_ORIGINS_KEY = 'terminal_cors_origins'

/** Fallback TOTP session duration (minutes) when none has been configured. */
const DEFAULT_SESSION_DURATION = 60

/** Fallback CORS origin (allow all) when none has been configured. */
const DEFAULT_CORS_ORIGINS = '*'

/**
 * Reads the current cors origins setting from system_state.
 * Used by index.ts to refresh the cached value after a config save.
 */
export function readCorsOrigins(db: SqliteAdapter): string {
  return readSystemStateValue(db, CORS_ORIGINS_KEY) ?? DEFAULT_CORS_ORIGINS
}

/**
 * Reads the current TOTP session duration in minutes from system_state.
 */
export function readTotpSessionDuration(db: SqliteAdapter): number {
  const raw = readSystemStateValue(db, TOTP_SESSION_DURATION_KEY)
  if (raw === null) return DEFAULT_SESSION_DURATION
  const parsed = parseInt(raw, 10)
  return Number.isNaN(parsed) ? DEFAULT_SESSION_DURATION : parsed
}

/**
 * GET /terminal — returns the terminal-access configuration the dashboard's
 * Config page renders: whether TOTP is enabled, the session duration, and the
 * configured CORS origins.
 */
const getTerminalConfig = createRoute({
  method: 'get',
  path: '/terminal',
  tags: ['Config'],
  summary: 'Get terminal configuration',
  responses: {
    200: {
      content: { 'application/json': { schema: TerminalConfigResponseSchema } },
      description: 'OK',
    },
  },
})

/**
 * PUT /terminal — persists the TOTP session duration and CORS origins to
 * `system_state`. Fields are optional and written independently; `index.ts`
 * re-reads the CORS value after a save so the change takes effect without a
 * server restart.
 */
const putTerminalConfig = createRoute({
  method: 'put',
  path: '/terminal',
  tags: ['Config'],
  summary: 'Save terminal configuration',
  request: {
    body: {
      content: { 'application/json': { schema: TerminalConfigBodySchema } },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ ok: z.literal(true) }) },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body',
    },
  },
})

/**
 * GET /logging — returns the current logging configuration (debug-level
 * toggle and optional log file path) for the dashboard's Config page editor.
 */
const getLoggingConfig = createRoute({
  method: 'get',
  path: '/logging',
  tags: ['Config'],
  summary: 'Get logging configuration',
  responses: {
    200: {
      content: {
        'application/json': { schema: LoggingConfigSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * PUT /logging — persists the debug-enabled toggle and log file path to
 * `system_state`. Both fields are optional; only the ones present in the body
 * are written, so the Config page can patch a single setting at a time.
 */
const putLoggingConfig = createRoute({
  method: 'put',
  path: '/logging',
  tags: ['Config'],
  summary: 'Save logging configuration',
  request: {
    body: {
      content: { 'application/json': { schema: LoggingConfigBodySchema } },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ ok: z.literal(true) }) },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body',
    },
  },
})

/**
 * GET /ops — returns the resolved operational config (refresh-interval
 * buckets, server task cadences, Anthropic rate cap) the dashboard config page
 * edits and the polling hooks read for their cadences (issue #339).
 */
const getOpsConfig = createRoute({
  method: 'get',
  path: '/ops',
  tags: ['Config'],
  summary: 'Get operational config',
  responses: {
    200: {
      content: { 'application/json': { schema: OpsConfigSchema } },
      description: 'OK',
    },
  },
})

/**
 * PUT /ops — persists a partial operational-config update to `system_state`
 * and refreshes the in-memory cache so the background loops, the Anthropic
 * rate limiter, and (on next fetch) the dashboard pick up the change live.
 * Returns the full resolved config so the client can update without a refetch.
 */
const putOpsConfig = createRoute({
  method: 'put',
  path: '/ops',
  tags: ['Config'],
  summary: 'Save operational config',
  request: {
    body: {
      content: { 'application/json': { schema: OpsConfigBodySchema } },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OpsConfigSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body',
    },
  },
})

/**
 * HTTP route group for the configuration the dashboard owns: terminal/TOTP,
 * logging, and operational cadences (#339). Backed by `system_state`; the
 * `opsConfig` store is injected so a `/ops` save refreshes the same cache the
 * background loops and Anthropic client read.
 */
export function configRouter(
  db: SqliteAdapter,
  opsConfig: OpsConfigStore,
): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getTerminalConfig, (context) => {
    const totpEnabled = getTotpSecret(db) !== null
    const sessionDurationMinutes = readTotpSessionDuration(db)
    const corsOrigins = readCorsOrigins(db)
    return context.json(
      { totpEnabled, sessionDurationMinutes, corsOrigins },
      200,
    )
  })

  app.openapi(putTerminalConfig, (context) => {
    const body = context.req.valid('json')
    if (body.sessionDurationMinutes !== undefined) {
      writeSystemStateValue(
        db,
        TOTP_SESSION_DURATION_KEY,
        String(body.sessionDurationMinutes),
      )
    }
    if (body.corsOrigins !== undefined) {
      writeSystemStateValue(db, CORS_ORIGINS_KEY, body.corsOrigins)
    }
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(getLoggingConfig, (context) => {
    const debugEnabled = readLogDebugEnabled(db)
    const filePath = readLogFilePath(db)
    return context.json({ debugEnabled, filePath }, 200)
  })

  app.openapi(putLoggingConfig, (context) => {
    const body = context.req.valid('json')
    if (body.debugEnabled !== undefined) {
      writeSystemStateValue(
        db,
        LOG_DEBUG_ENABLED_KEY,
        String(body.debugEnabled),
      )
    }
    if (body.filePath !== undefined) {
      writeSystemStateValue(
        db,
        LOG_FILE_PATH_KEY,
        body.filePath === null ? '' : body.filePath,
      )
    }
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(getOpsConfig, (context) => {
    return context.json(opsConfig.read(), 200)
  })

  app.openapi(putOpsConfig, (context) => {
    const body = context.req.valid('json')
    const resolved = opsConfig.write(body)
    return context.json(resolved, 200)
  })

  return app
}
