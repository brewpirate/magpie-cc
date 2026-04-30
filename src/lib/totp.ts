import { generateSecret as gen, verifySync, generateURI } from "otplib";
import type { Database } from "bun:sqlite";

const SECRET_KEY = "terminal_totp_secret";
// One step (30s) of tolerance on each side to absorb device clock drift
const EPOCH_TOLERANCE_SEC = 30;

export function getTotpSecret(db: Database): string | null {
  const row = db
    .prepare(`SELECT value FROM system_state WHERE key=?`)
    .get(SECRET_KEY) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setTotpSecret(db: Database, secret: string): void {
  db.prepare(
    `INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES (?, ?, ?)`,
  ).run(SECRET_KEY, secret, new Date().toISOString());
}

export function clearTotpSecret(db: Database): void {
  db.prepare(`DELETE FROM system_state WHERE key=?`).run(SECRET_KEY);
}

export function generateTotpSecret(): string {
  return gen();
}

export function verifyTotpCode(secret: string, code: string): boolean {
  if (!/^\d{6}$/.test(code.trim())) return false;
  try {
    const r = verifySync({
      token: code.trim(),
      secret,
      epochTolerance: EPOCH_TOLERANCE_SEC,
    });
    // otplib v13 returns { valid, delta, epoch, timeStep }; older versions returned a bare boolean
    if (typeof r === "boolean") return r;
    if (r && typeof r === "object" && "valid" in r) return Boolean((r as { valid: unknown }).valid);
    return false;
  } catch (err) {
    // Malformed/short secret → treat as auth failure rather than 500
    console.error("[totp] verify failed:", (err as Error).message);
    return false;
  }
}

export function buildAuthUri(secret: string, label = "Command Centre", issuer = "Helios"): string {
  return generateURI({ label, issuer, secret });
}
