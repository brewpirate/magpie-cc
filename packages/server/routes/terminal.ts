import {
  ErrorSchema,
  OkSchema,
  TerminalAuthModeSchema,
  TotpSessionSchema,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { SqliteAdapter } from 'zqlite'
import {
  buildAuthUri,
  clearTotpSecret,
  generateTotpSecret,
  getTotpSecret,
  setTotpSecret,
  verifyTotpCode,
} from '../lib/totp'
import { createTotpSession } from '../lib/totp-sessions'
import { readTotpSessionDuration } from './config'

/**
 * GET /terminal/config — tells the dashboard which auth mode the terminal
 * WebSocket requires (`totp` when a secret is set, otherwise `none`) so the
 * client knows whether to prompt for a code before connecting.
 */
const getTerminalConfigRoute = createRoute({
  method: 'get',
  path: '/terminal/config',
  tags: ['Terminal'],
  summary: 'Whether the terminal WebSocket requires a TOTP code',
  responses: {
    200: {
      content: { 'application/json': { schema: TerminalAuthModeSchema } },
      description: 'OK',
    },
  },
})

/**
 * GET /terminal/totp/status — reports whether a TOTP secret is currently
 * configured. The dashboard's Config page uses this to render "TOTP enabled"
 * versus the setup flow.
 */
const getTotpStatusRoute = createRoute({
  method: 'get',
  path: '/terminal/totp/status',
  tags: ['Terminal'],
  summary: 'Whether a TOTP secret is configured',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ configured: z.boolean() }) },
      },
      description: 'OK',
    },
  },
})

/**
 * POST /terminal/totp/setup — generates a fresh TOTP secret and its
 * provisioning URI WITHOUT persisting either. The secret is returned to the
 * caller, who must confirm it via {@link postTotpConfirmRoute} before it's
 * stored. See that route for the rationale behind the setup/confirm split.
 */
const postTotpSetupRoute = createRoute({
  method: 'post',
  path: '/terminal/totp/setup',
  tags: ['Terminal'],
  summary: 'Generate a fresh (unpersisted) TOTP secret + provisioning URI',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ secret: z.string(), uri: z.string() }),
        },
      },
      description: 'OK',
    },
  },
})

/**
 * POST /terminal/totp/confirm — persists a TOTP secret only after the caller
 * proves a working code against it. The two-step setup/confirm split ensures
 * the authenticator app was actually seeded before the secret lands in
 * `system_state`. 400 when the supplied code doesn't verify.
 */
const postTotpConfirmRoute = createRoute({
  method: 'post',
  path: '/terminal/totp/confirm',
  tags: ['Terminal'],
  summary: 'Persist a TOTP secret after the caller proves a working code',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z.object({ secret: z.string(), code: z.string() }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: "Code didn't verify",
    },
  },
})

/**
 * POST /terminal/totp/disable — clears the stored TOTP secret, turning the
 * terminal WebSocket back into an unauthenticated (`none`) endpoint.
 */
const postTotpDisableRoute = createRoute({
  method: 'post',
  path: '/terminal/totp/disable',
  tags: ['Terminal'],
  summary: 'Clear the configured TOTP secret',
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
  },
})

/**
 * POST /terminal/totp/verify — checks a TOTP code against the stored secret
 * and, on success, mints a session token so the operator doesn't re-enter a
 * code on every terminal reconnect within the configured window. 401 when
 * TOTP isn't configured or the code is wrong.
 */
const postTotpVerifyRoute = createRoute({
  method: 'post',
  path: '/terminal/totp/verify',
  tags: ['Terminal'],
  summary: 'Verify a TOTP code and issue a session token',
  request: {
    body: {
      required: true,
      content: {
        'application/json': { schema: z.object({ code: z.string() }) },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: TotpSessionSchema } },
      description: 'OK',
    },
    401: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'TOTP not configured or invalid code',
    },
  },
})

/**
 * HTTP route group for terminal-access auth — TOTP setup, confirm,
 * verify, and disable flows plus the small config endpoint the
 * dashboard reads to decide whether to render the TOTP prompt.
 * Previously inlined in `index.ts`; extracted to make the terminal-
 * auth surface discoverable alongside the rest of the API. Reaches
 * into `routes/config` for `readTotpSessionDuration` (the session-
 * window setting); this cross-router dependency mirrors the existing
 * pattern in `index.ts`.
 */
export function terminalRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getTerminalConfigRoute, (context) => {
    return context.json(
      { authMode: getTotpSecret(db) ? ('totp' as const) : ('none' as const) },
      200,
    )
  })

  app.openapi(getTotpStatusRoute, (context) => {
    return context.json({ configured: Boolean(getTotpSecret(db)) }, 200)
  })

  app.openapi(postTotpSetupRoute, (context) => {
    // Generates a fresh secret WITHOUT persisting. Caller verifies a
    // code first via /terminal/totp/confirm to prove the authenticator
    // was successfully seeded before the secret lands in system_state.
    const secret = generateTotpSecret()
    return context.json({ secret, uri: buildAuthUri(secret) }, 200)
  })

  app.openapi(postTotpConfirmRoute, (context) => {
    // Presence of secret+code is validated by createRoute's request.body;
    // the handler only does the semantic check (does the code actually
    // verify against the secret) before persisting.
    const { secret, code } = context.req.valid('json')
    if (!verifyTotpCode(secret, code))
      return context.json({ error: "code didn't verify" }, 400)
    setTotpSecret(db, secret)
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(postTotpDisableRoute, (context) => {
    clearTotpSecret(db)
    return context.json({ ok: true as const }, 200)
  })

  /**
   * Verify a TOTP code at runtime and issue a session token so callers
   * don't need to re-enter a code for each reconnect within the
   * configured window. Session duration is owned by routes/config.
   */
  app.openapi(postTotpVerifyRoute, (context) => {
    const { code } = context.req.valid('json')
    const secret = getTotpSecret(db)
    if (!secret) return context.json({ error: 'totp not configured' }, 401)
    if (!verifyTotpCode(secret, code))
      return context.json({ error: 'invalid code' }, 401)
    const durationMinutes = readTotpSessionDuration(db)
    const session = createTotpSession(db, durationMinutes)
    return context.json(session, 200)
  })

  return app
}
