import { z } from 'zod'
import { createInsertSchema } from 'zqlite'

/**
 * Row schema for the `account_usage_snapshots` table — a time series of the
 * plan-usage state per account (issue #306, Phase 3). One row is written on
 * every *successful* upstream usage fetch (route-triggered or by the 5-minute
 * server capture loop), so the dashboard can later chart session/weekly
 * utilization over time per account.
 *
 * `id` is `INTEGER PRIMARY KEY AUTOINCREMENT` — hand-written DDL (same reason
 * as {@link OtelEventRowSchema}). `weekly_data`, `extra_usage`, and
 * `raw_response` hold JSON strings: the first two are the structured arrays we
 * already mapped, and `raw_response` is the full normalized `UsageLimits`
 * result serialized for forensics / future re-derivation. `session_used_pct`
 * and `session_resets_at` are denormalized out of the session window so the
 * common chart query avoids JSON extraction.
 */
export const AccountUsageSnapshotRowSchema = z.object({
  id: z.number().int().optional(),
  account_id: z.string(),
  captured_at: z.iso.datetime(),
  plan: z.string().nullable(),
  session_used_pct: z.number().int().nullable(),
  session_resets_at: z.iso.datetime().nullable(),
  weekly_data: z.string(),
  extra_usage: z.string().nullable(),
  raw_response: z.string(),
})

export type AccountUsageSnapshotRow = z.infer<
  typeof AccountUsageSnapshotRowSchema
>

export const AccountUsageSnapshotRowInsertSchema = createInsertSchema(
  AccountUsageSnapshotRowSchema,
)

/** Hand-written DDL required for `INTEGER PRIMARY KEY AUTOINCREMENT`. */
export const CREATE_ACCOUNT_USAGE_SNAPSHOTS_DDL = `CREATE TABLE IF NOT EXISTS account_usage_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  plan TEXT,
  session_used_pct INTEGER,
  session_resets_at TEXT,
  weekly_data TEXT NOT NULL,
  extra_usage TEXT,
  raw_response TEXT NOT NULL
)`

export const ACCOUNT_USAGE_SNAPSHOTS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_account_usage_snapshots_account_captured ON account_usage_snapshots(account_id, captured_at DESC)',
]
