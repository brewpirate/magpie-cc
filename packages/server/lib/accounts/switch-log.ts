import { AccountSwitchRowSchema, nowIso } from '@helios/core'
import { z } from 'zod'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'

/**
 * Append-input slice for {@link AccountSwitchLog.appendSwitch}, derived from
 * {@link AccountSwitchRowSchema} via `.pick()` so the row schema stays the
 * single source of truth (per `.claude/rules/zod-schemas.md`). The caller does
 * NOT supply `switched_at` — the log stamps it on insert.
 */
export const AccountSwitchAppendSchema = AccountSwitchRowSchema.pick({
  account_id: true,
  previous_account_id: true,
})
export type AccountSwitchAppend = z.infer<typeof AccountSwitchAppendSchema>

/**
 * Read/write surface over the `account_switches` table (issue #306, Phase 2).
 * The log is append-only; rows are never updated or deleted. The dashboard's
 * change-version signal is `MAX(id)`; per-turn attribution is "the latest
 * row with `switched_at <= timestampIso`".
 */
export interface AccountSwitchLog {
  /** Append a switch event; `switched_at` is stamped now. */
  appendSwitch(opts: AccountSwitchAppend): void
  /**
   * `MAX(id)` of the log (or 0 when empty). Replaces the legacy mtime of
   * `accounts.json` as the dashboard's change-version poll target.
   */
  latestVersion(): number
  /**
   * Resolves which account was active at a given instant — the latest switch
   * row with `switched_at <= timestampIso`. Returns null for a timestamp
   * before the first switch (i.e. facts from before the Phase 2 boundary are
   * unattributed).
   */
  accountAtTime(timestampIso: string): string | null
  /** Total row count — used by the Phase 2 bootstrap guard. */
  count(): number
}

/**
 * Builds an {@link AccountSwitchLog} bound to `db`.
 *
 * @param db - The SQLite adapter the prepared statements bind to.
 */
export function createAccountSwitchLog(db: SqliteAdapter): AccountSwitchLog {
  const insertSwitch = defineWrite({
    db,
    params: AccountSwitchRowSchema.pick({
      switched_at: true,
      account_id: true,
      previous_account_id: true,
    }),
    sql: `INSERT INTO account_switches (switched_at, account_id, previous_account_id)
          VALUES ($switched_at, $account_id, $previous_account_id)`,
  })

  // Aggregate results — bare scalars, nothing to derive from the row schema.
  const selectLatestId = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ version: z.number().int() }),
    sql: 'SELECT COALESCE(MAX(id), 0) AS version FROM account_switches',
  })

  const selectAccountAtTime = defineQuery({
    db,
    params: z.object({ timestampIso: z.iso.datetime() }),
    result: AccountSwitchRowSchema.pick({ account_id: true }),
    sql: 'SELECT account_id FROM account_switches WHERE switched_at <= $timestampIso ORDER BY switched_at DESC LIMIT 1',
  })

  const selectCount = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ n: z.number().int() }),
    sql: 'SELECT COUNT(*) AS n FROM account_switches',
  })

  return {
    appendSwitch: (opts: AccountSwitchAppend): void => {
      insertSwitch.runInTransaction({
        switched_at: nowIso(),
        account_id: opts.account_id,
        previous_account_id: opts.previous_account_id,
      })
    },
    latestVersion: (): number => selectLatestId.one({})?.version ?? 0,
    accountAtTime: (timestampIso: string): string | null =>
      selectAccountAtTime.one({ timestampIso })?.account_id ?? null,
    count: (): number => selectCount.one({})?.n ?? 0,
  }
}
