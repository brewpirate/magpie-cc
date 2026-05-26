import { ErrorSchema } from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { SqliteAdapter } from 'zqlite'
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

const TOTP_SESSION_DURATION_KEY = 'terminal_totp_session_duration_minutes'
const CORS_ORIGINS_KEY = 'terminal_cors_origins'
const DEFAULT_SESSION_DURATION = 60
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

const TerminalConfigResponseSchema = z.object({
  totpEnabled: z.boolean(),
  sessionDurationMinutes: z.number(),
  corsOrigins: z.string(),
})

const TerminalConfigBodySchema = z.object({
  sessionDurationMinutes: z.number().int().min(1).max(10_080).optional(),
  corsOrigins: z.string().optional(),
})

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

const LoggingConfigResponseSchema = z.object({
  debugEnabled: z.boolean(),
  filePath: z.string().nullable(),
})

const LoggingConfigBodySchema = z.object({
  debugEnabled: z.boolean().optional(),
  filePath: z.string().nullable().optional(),
})

const getLoggingConfig = createRoute({
  method: 'get',
  path: '/logging',
  tags: ['Config'],
  summary: 'Get logging configuration',
  responses: {
    200: {
      content: {
        'application/json': { schema: LoggingConfigResponseSchema },
      },
      description: 'OK',
    },
  },
})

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
 * HTTP route group for terminal + TOTP configuration the dashboard owns.
 * Backed by `system_state`; powers the Config page's editor.
 */
export function configRouter(db: SqliteAdapter): OpenAPIHono {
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

  return app
}
