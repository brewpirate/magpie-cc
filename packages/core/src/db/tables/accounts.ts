import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `accounts` table — the SQLite-backed catalog of Claude
 * accounts that replaces both `~/.claude-switch/accounts.json` (metadata) and
 * the per-slot `account<id>.credentials.json` files (issue #306, Phase 1).
 *
 * `id` is the claude-switch slot id (stable string, not autoincrement), kept
 * compatible with the legacy `active` file's contents so the migration is
 * one-way without breaking in-flight users. `credentials` is the raw OAuth
 * blob the Claude CLI itself reads (a JSON string); the only on-disk
 * credential artifact that *remains* is the live `~/.claude/.credentials.json`
 * (the CLI's read target) — the switch handler writes that file from this
 * column. `deleted_at` is a soft-delete tombstone so historical
 * `account_switches` / `account_usage_snapshots` references (Phases 2–3) still
 * resolve a name; soft-delete also clears `credentials` so secrets don't
 * survive a delete.
 */
export const AccountRowSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  username: z.string(),
  description: z.string(),
  credentials: z.string().nullable(),
  last_used_at: z.iso.datetime().nullable(),
  created_at: z.iso.datetime(),
  deleted_at: z.iso.datetime().nullable(),
})

export type AccountRow = z.infer<typeof AccountRowSchema>

export const AccountRowInsertSchema = createInsertSchema(AccountRowSchema)
export const AccountRowUpdateSchema = createUpdateSchema(
  AccountRowSchema,
).extend({
  id: z.string(),
})

export const CREATE_ACCOUNTS_DDL = zodToSqliteDDL({
  table: 'accounts',
  schema: AccountRowSchema,
  primaryKey: ['id'],
})
