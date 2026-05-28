import { z } from 'zod'
import { createInsertSchema } from 'zqlite'

/**
 * Row schema for the `account_switches` table — an append-only log of every
 * account switch (issue #306, Phase 2). Drives per-turn attribution: any fact
 * with a timestamp resolves to the account that was active at that instant
 * via `accountAtTime(t)` (the latest switch row with `switched_at <= t`).
 *
 * `id` is `INTEGER PRIMARY KEY AUTOINCREMENT` — hand-written DDL because
 * `zodToSqliteDDL` can't emit AUTOINCREMENT. `id` is optional on the schema
 * because it is absent on insert and present on select (same pattern as
 * {@link OtelEventRowSchema}). `MAX(id)` doubles as the dashboard's
 * change-version signal, replacing the previous mtime-of-accounts.json poll.
 *
 * `previous_account_id` is nullable for the bootstrap row inserted at the
 * Phase 2 migration boundary (no prior account) and for any future case
 * where the active pointer was absent before the switch.
 */
export const AccountSwitchRowSchema = z.object({
  id: z.number().int().optional(),
  switched_at: z.iso.datetime(),
  account_id: z.string(),
  previous_account_id: z.string().nullable(),
})

export type AccountSwitchRow = z.infer<typeof AccountSwitchRowSchema>

export const AccountSwitchRowInsertSchema = createInsertSchema(
  AccountSwitchRowSchema,
)

/** Hand-written DDL required for `INTEGER PRIMARY KEY AUTOINCREMENT`. */
export const CREATE_ACCOUNT_SWITCHES_DDL = `CREATE TABLE IF NOT EXISTS account_switches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  switched_at TEXT NOT NULL,
  account_id TEXT NOT NULL,
  previous_account_id TEXT
)`

export const ACCOUNT_SWITCHES_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_account_switches_switched_at ON account_switches(switched_at DESC)',
]
