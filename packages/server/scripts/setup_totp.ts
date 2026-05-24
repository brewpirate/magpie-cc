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
import qrcode from 'qrcode-terminal'
import { getDb } from '../db'
import {
  buildAuthUri,
  generateTotpSecret,
  setTotpSecret,
  verifyTotpCode,
} from '../lib/totp'

function ask(prompt: string): Promise<string> {
  process.stdout.write(prompt)
  return new Promise((resolve) => {
    process.stdin.resume()
    process.stdin.setEncoding('utf8')
    process.stdin.once('data', (data: Buffer) => {
      process.stdin.pause()
      resolve(data.toString('utf8').trim())
    })
  })
}

async function main(): Promise<void> {
  const db = getDb()
  const secret = generateTotpSecret()
  const uri = buildAuthUri(secret)

  qrcode.generate(uri, { small: true })

  for (let attempt = 1; attempt <= 3; attempt++) {
    const code = await ask('Enter the current 6-digit code to confirm: ')
    if (verifyTotpCode(secret, code)) {
      setTotpSecret(db, secret)

      process.exit(0)
    }
  }

  process.exit(1)
}

main().catch((_e) => {
  process.exit(1)
})
