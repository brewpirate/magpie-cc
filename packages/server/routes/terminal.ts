import { OpenAPIHono } from '@hono/zod-openapi'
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

  app.get('/terminal/config', (context) => {
    return context.json({ auth: getTotpSecret(db) ? 'totp' : 'none' })
  })

  app.get('/terminal/totp/status', (context) => {
    return context.json({ configured: Boolean(getTotpSecret(db)) })
  })

  app.post('/terminal/totp/setup', (context) => {
    // Generates a fresh secret WITHOUT persisting. Caller verifies a
    // code first via /terminal/totp/confirm to prove the authenticator
    // was successfully seeded before the secret lands in system_state.
    const secret = generateTotpSecret()
    return context.json({ secret, uri: buildAuthUri(secret) })
  })

  app.post('/terminal/totp/confirm', async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      secret?: string
      code?: string
    } | null
    if (!(body?.secret && body?.code))
      return context.json({ error: 'secret and code required' }, 400)
    if (!verifyTotpCode(body.secret, body.code))
      return context.json({ error: "code didn't verify" }, 400)
    setTotpSecret(db, body.secret)
    return context.json({ ok: true as const })
  })

  app.post('/terminal/totp/disable', (context) => {
    clearTotpSecret(db)
    return context.json({ ok: true as const })
  })

  /**
   * Verify a TOTP code at runtime and issue a session token so callers
   * don't need to re-enter a code for each reconnect within the
   * configured window. Session duration is owned by routes/config.
   */
  app.post('/terminal/totp/verify', async (context) => {
    const body = (await context.req.json().catch(() => null)) as {
      code?: string
    } | null
    if (!body?.code) return context.json({ error: 'code required' }, 400)
    const secret = getTotpSecret(db)
    if (!secret) return context.json({ error: 'totp not configured' }, 401)
    if (!verifyTotpCode(secret, body.code))
      return context.json({ error: 'invalid code' }, 401)
    const durationMinutes = readTotpSessionDuration(db)
    const session = createTotpSession(db, durationMinutes)
    return context.json(session)
  })

  return app
}
