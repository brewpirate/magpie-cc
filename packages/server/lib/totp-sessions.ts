import { nowIso } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'

/**
 * Default lifetime for a TOTP-exchanged session token when the caller doesn't
 * override it — one hour balances "don't re-enter the code constantly" against
 * limiting the blast radius of a leaked terminal token.
 */
const DEFAULT_DURATION_MINUTES = 60

const TotpSessionTokenRowSchema = z.object({ token: z.string() })

/**
 * Issues a new opaque session token after successful TOTP verification.
 * The token is valid for `durationMinutes` and can be used at the WebSocket
 * upgrade instead of a fresh 30-second TOTP code.
 */
export function createTotpSession(
  db: SqliteAdapter,
  durationMinutes: number = DEFAULT_DURATION_MINUTES,
): { token: string; expiresAt: string } {
  const insertTotpSession = defineWrite({
    db,
    params: z.object({
      token: z.string(),
      created_at: z.iso.datetime(),
      expires_at: z.iso.datetime(),
    }),
    sql: 'INSERT INTO totp_sessions (token, created_at, expires_at) VALUES ($token, $created_at, $expires_at)',
  })

  const token = crypto.randomUUID()
  const createdAt = nowIso()
  const expiresAt = new Date(
    Date.now() + durationMinutes * 60 * 1000,
  ).toISOString()
  insertTotpSession.runInTransaction({
    token,
    created_at: createdAt,
    expires_at: expiresAt,
  })
  return { token, expiresAt }
}

/**
 * Returns true if the token exists in the DB and has not yet expired.
 */
export function validateTotpSession(db: SqliteAdapter, token: string): boolean {
  const findUnexpiredSession = defineQuery({
    db,
    params: z.object({
      token: z.string(),
      now_iso: z.iso.datetime(),
    }),
    result: TotpSessionTokenRowSchema,
    sql: 'SELECT token FROM totp_sessions WHERE token = $token AND expires_at > $now_iso',
  })
  const row = findUnexpiredSession.one({
    token,
    now_iso: nowIso(),
  })
  return row !== null
}

/**
 * Removes all expired session tokens. Safe to run periodically.
 */
export function cleanExpiredTotpSessions(db: SqliteAdapter): void {
  const deleteExpiredSessions = defineWrite({
    db,
    params: z.object({ now_iso: z.iso.datetime() }),
    sql: 'DELETE FROM totp_sessions WHERE expires_at <= $now_iso',
  })
  deleteExpiredSessions.runInTransaction({ now_iso: nowIso() })
}
