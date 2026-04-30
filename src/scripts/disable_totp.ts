#!/usr/bin/env bun
import { getDb } from "../db";
import { clearTotpSecret, getTotpSecret } from "../lib/totp";

const db = getDb();
if (!getTotpSecret(db)) {
  console.log("TOTP is not currently configured.");
  process.exit(0);
}
clearTotpSecret(db);
console.log("✓ TOTP secret cleared. Terminal access is no longer gated.");
console.log("Re-enable with: bun run src/scripts/setup_totp.ts");
