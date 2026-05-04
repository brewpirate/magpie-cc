import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { Database } from 'bun:sqlite'
import { ErrorSchema } from '@helios/core'
import { getTotpSecret } from '../lib/totp'

const TOTP_SESSION_DURATION_KEY = 'terminal_totp_session_duration_minutes'
const CORS_ORIGINS_KEY = 'terminal_cors_origins'
const DEFAULT_SESSION_DURATION = 60
const DEFAULT_CORS_ORIGINS = '*'

function readSystemStateValue(db: Database, key: string): string | null {
  const row = db
    .prepare(`SELECT value FROM system_state WHERE key=?`)
    .get(key) as { value: string } | undefined
  return row?.value ?? null
}

function writeSystemStateValue(db: Database, key: string, value: string): void {
  db.prepare(
    `INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES (?, ?, ?)`,
  ).run(key, value, new Date().toISOString())
}

/**
 * Reads the current cors origins setting from system_state.
 * Used by index.ts to refresh the cached value after a config save.
 */
export function readCorsOrigins(db: Database): string {
  return readSystemStateValue(db, CORS_ORIGINS_KEY) ?? DEFAULT_CORS_ORIGINS
}

/**
 * Reads the current TOTP session duration in minutes from system_state.
 */
export function readTotpSessionDuration(db: Database): number {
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
  sessionDurationMinutes: z.number().int().min(1).max(10080).optional(),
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

export function configRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getTerminalConfig, (c) => {
    const totpEnabled = getTotpSecret(db) !== null
    const sessionDurationMinutes = readTotpSessionDuration(db)
    const corsOrigins = readCorsOrigins(db)
    return c.json({ totpEnabled, sessionDurationMinutes, corsOrigins }, 200)
  })

  app.openapi(putTerminalConfig, async (c) => {
    const body = c.req.valid('json')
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
    return c.json({ ok: true as const }, 200)
  })

  return app
}
