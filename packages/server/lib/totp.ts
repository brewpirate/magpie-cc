import type { Database } from 'bun:sqlite'
import { generateSecret as gen, generateURI, verifySync } from 'otplib'
import { z } from 'zod'

const SECRET_KEY = 'terminal_totp_secret'
// One step (30s) of tolerance on each side to absorb device clock drift
const EPOCH_TOLERANCE_SEC = 30

const TotpSecretRowSchema = z.object({ value: z.string().nullable() })

export function getTotpSecret(db: Database): string | null {
  const raw = db
    .prepare(`SELECT value FROM system_state WHERE key=?`)
    .get(SECRET_KEY)
  if (!raw) return null
  return TotpSecretRowSchema.parse(raw).value
}

export function setTotpSecret(db: Database, secret: string): void {
  db.prepare(
    `INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES (?, ?, ?)`,
  ).run(SECRET_KEY, secret, new Date().toISOString())
}

export function clearTotpSecret(db: Database): void {
  db.prepare(`DELETE FROM system_state WHERE key=?`).run(SECRET_KEY)
}

export function generateTotpSecret(): string {
  return gen()
}

export function verifyTotpCode(secret: string, code: string): boolean {
  if (!/^\d{6}$/.test(code.trim())) return false
  try {
    const verifyResult = verifySync({
      token: code.trim(),
      secret,
      epochTolerance: EPOCH_TOLERANCE_SEC,
    })
    // otplib v13 returns { valid, delta, epoch, timeStep }; older versions returned a bare boolean
    if (typeof verifyResult === 'boolean') return verifyResult
    if (
      verifyResult &&
      typeof verifyResult === 'object' &&
      'valid' in verifyResult
    )
      return Boolean((verifyResult as { valid: unknown }).valid)
    return false
  } catch (_err) {
    return false
  }
}

export function buildAuthUri(
  secret: string,
  label = 'Command Centre',
  issuer = 'Helios',
): string {
  return generateURI({ label, issuer, secret })
}
