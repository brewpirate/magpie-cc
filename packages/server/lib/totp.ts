import { nowIso } from '@magpie/core'
import { generateSecret as gen, generateURI, verifySync } from 'otplib'
import { z } from 'zod'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'

/** system_state key under which the shared TOTP secret is persisted; one well-known key so the setup script and the WS gate read the same row. */
const SECRET_KEY = 'terminal_totp_secret'
/** One step (30s) of tolerance on each side to absorb device clock drift. */
const EPOCH_TOLERANCE_SEC = 30

const TotpSecretRowSchema = z.object({ value: z.string().nullable() })

/**
 * Reads the persisted TOTP shared secret from `system_state`. Returns
 * `null` when no secret has been set yet — the terminal-WS gate treats
 * that as "TOTP disabled" and skips the second factor entirely.
 */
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

/**
 * Persists the TOTP shared secret to `system_state`. Replaces any
 * existing secret (only one is supported at a time — multi-secret
 * rotation is a future concern).
 */
export function setTotpSecret(db: SqliteAdapter, secret: string): void {
  const upsertTotpSecret = defineWrite({
    db,
    params: z.object({
      key: z.string(),
      value: z.string(),
      updated_at: z.iso.datetime(),
    }),
    sql: 'INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES ($key, $value, $updated_at)',
  })
  upsertTotpSecret.runInTransaction({
    key: SECRET_KEY,
    value: secret,
    updated_at: nowIso(),
  })
}

/**
 * Removes the persisted TOTP secret. Operator-driven "disable TOTP"
 * action. Subsequent terminal connects skip the second factor.
 */
export function clearTotpSecret(db: SqliteAdapter): void {
  const deleteTotpSecret = defineWrite({
    db,
    params: z.object({ key: z.string() }),
    sql: 'DELETE FROM system_state WHERE key = $key',
  })
  deleteTotpSecret.runInTransaction({ key: SECRET_KEY })
}

/**
 * Thin wrapper over `otplib.generateSecret` — kept in this module so
 * `routes/config.ts` doesn't import the otplib surface directly and
 * future secret-strength tuning lives in one file.
 */
export function generateTotpSecret(): string {
  return gen()
}

/**
 * Verifies a 6-digit TOTP code against the shared secret with
 * {@link EPOCH_TOLERANCE_SEC} tolerance on each side (covers device
 * clock drift up to one 30-s step). Defensive about the otplib v13 vs
 * older return-shape difference — falls back to `false` on any
 * structural surprise rather than throwing through the request path.
 */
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

/**
 * Builds the `otpauth://...` URI an authenticator app reads to register
 * the secret (rendered as a QR code in the Config page). `label` and
 * `issuer` show up in the operator's authenticator app entry.
 */
export function buildAuthUri(
  secret: string,
  label = 'Command Centre',
  issuer = 'Magpie',
): string {
  return generateURI({ label, issuer, secret })
}
