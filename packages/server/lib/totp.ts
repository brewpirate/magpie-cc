import { nowIso } from '@helios/core'
import { generateSecret as gen, generateURI, verifySync } from 'otplib'
import { z } from 'zod'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'

const SECRET_KEY = 'terminal_totp_secret'
// One step (30s) of tolerance on each side to absorb device clock drift
const EPOCH_TOLERANCE_SEC = 30

const TotpSecretRowSchema = z.object({ value: z.string().nullable() })

export function getTotpSecret(db: SqliteAdapter): string | null {
  const findTotpSecret = defineQuery({
    db,
    params: z.object({ key: z.string() }),
    result: TotpSecretRowSchema,
    sql: 'SELECT value FROM system_state WHERE key = $key',
  })
  const row = findTotpSecret.one({ key: SECRET_KEY })
  return row ? row.value : null
}

export function setTotpSecret(db: SqliteAdapter, secret: string): void {
  const upsertTotpSecret = defineQuery({
    db,
    params: z.object({
      key: z.string(),
      value: z.string(),
      updated_at: z.iso.datetime(),
    }),
    result: z.object({}),
    sql: 'INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES ($key, $value, $updated_at)',
  })
  execWrite(db, () => {
    upsertTotpSecret.run({
      key: SECRET_KEY,
      value: secret,
      updated_at: nowIso(),
    })
  })
}

export function clearTotpSecret(db: SqliteAdapter): void {
  const deleteTotpSecret = defineQuery({
    db,
    params: z.object({ key: z.string() }),
    result: z.object({}),
    sql: 'DELETE FROM system_state WHERE key = $key',
  })
  execWrite(db, () => {
    deleteTotpSecret.run({ key: SECRET_KEY })
  })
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
