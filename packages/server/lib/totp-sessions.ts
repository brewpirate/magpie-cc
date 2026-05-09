import type { Database } from 'bun:sqlite'
import { z } from 'zod'

const DEFAULT_DURATION_MINUTES = 60

const TotpSessionTokenRowSchema = z.object({ token: z.string() })

/**
 * Issues a new opaque session token after successful TOTP verification.
 * The token is valid for `durationMinutes` and can be used at the WebSocket
 * upgrade instead of a fresh 30-second TOTP code.
 */
export function createTotpSession(
  db: Database,
  durationMinutes: number = DEFAULT_DURATION_MINUTES,
): { token: string; expiresAt: string } {
  const token = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  const expiresAt = new Date(
    Date.now() + durationMinutes * 60 * 1000,
  ).toISOString()
  db.prepare(
    `INSERT INTO totp_sessions (token, created_at, expires_at) VALUES (?, ?, ?)`,
  ).run(token, createdAt, expiresAt)
  return { token, expiresAt }
}

/**
 * Returns true if the token exists in the DB and has not yet expired.
 */
export function validateTotpSession(db: Database, token: string): boolean {
  const raw = db
    .prepare(`SELECT token FROM totp_sessions WHERE token=? AND expires_at > ?`)
    .get(token, new Date().toISOString())
  if (!raw) return false
  TotpSessionTokenRowSchema.parse(raw)
  return true
}

/**
 * Removes all expired session tokens. Safe to run periodically.
 */
export function cleanExpiredTotpSessions(db: Database): void {
  db.prepare(`DELETE FROM totp_sessions WHERE expires_at <= ?`).run(
    new Date().toISOString(),
  )
}
