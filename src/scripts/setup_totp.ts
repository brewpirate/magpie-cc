#!/usr/bin/env bun
/**
 * Configure TOTP for the embedded terminal.
 *
 * Generates a fresh secret, prints a QR code for any authenticator app
 * (Google Authenticator, 1Password, Authy, …), verifies you can produce a
 * valid code, then stores the secret in system_state so the WS gate kicks in.
 *
 * Re-run to rotate. Use disable_totp.ts to remove.
 */
import qrcode from "qrcode-terminal";
import { getDb } from "../db";
import {
  generateTotpSecret,
  setTotpSecret,
  buildAuthUri,
  verifyTotpCode,
} from "../lib/totp";

function ask(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.once("data", (data: Buffer) => {
      process.stdin.pause();
      resolve(data.toString("utf8").trim());
    });
  });
}

async function main() {
  const db = getDb();
  const secret = generateTotpSecret();
  const uri = buildAuthUri(secret);

  console.log("\nTerminal access — TOTP setup\n");
  console.log("Scan this QR with your authenticator (1Password / Authy / Google Authenticator):\n");
  qrcode.generate(uri, { small: true });
  console.log(`\nIf the QR isn't scanning, paste this into your app:`);
  console.log(`  Secret (base32): ${secret}`);
  console.log(`  Type: TOTP, 30s window, 6 digits, SHA-1\n`);

  for (let attempt = 1; attempt <= 3; attempt++) {
    const code = await ask("Enter the current 6-digit code to confirm: ");
    if (verifyTotpCode(secret, code)) {
      setTotpSecret(db, secret);
      console.log("\n✓ TOTP verified and saved. Terminal access now requires a code.\n");
      console.log("To disable: bun run src/scripts/disable_totp.ts");
      process.exit(0);
    }
    console.log(`✗ Code didn't verify (attempt ${attempt}/3).`);
  }
  console.log("\nGave up after 3 attempts. Secret not saved. Re-run to retry.");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
