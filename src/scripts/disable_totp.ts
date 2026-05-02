#!/usr/bin/env bun
import { getDb } from '../db'
import { clearTotpSecret, getTotpSecret } from '../lib/totp'

const db = getDb()
if (!getTotpSecret(db)) {
  process.exit(0)
}
clearTotpSecret(db)
