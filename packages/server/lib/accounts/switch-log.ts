import {
  type AccountSwitchRow,
  AccountSwitchRowSchema,
  nowIso,
} from '@helios/core'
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
  /**
   * Batch variant of {@link accountAtTime}: resolves attribution for a list of
   * timestamps in one round-trip via a `json_each` CTE + ROW_NUMBER window
   * function (issue #306, Phase 4). Avoids N correlated subqueries when the
   * dashboard needs per-row attribution for an aggregate or event timeline.
   * Returns a Map keyed by the input ISO string; null entries mean the
   * timestamp predates the first switch.
   */
  accountsAtTimes(opts: {
    timestampIsos: readonly string[]
  }): Map<string, string | null>
  /**
   * Switch rows whose `switched_at` falls inside `[fromIso, toIso]`, ordered
   * ascending by `switched_at` (issue #306, Phase 4). Either bound may be
   * null to leave that end unbounded; both null returns the entire log.
   * Used by the session-detail credential-timeline strip.
   */
  switchesInWindow(opts: {
    fromIso: string | null
    toIso: string | null
  }): AccountSwitchRow[]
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

  // Batch attribution: a CTE expands the JSON-array input into one row per
  // timestamp, LEFT JOIN against `account_switches` keeps timestamps that
  // predate every switch (account_id NULL), and the ROW_NUMBER window picks
  // the latest switch <= each timestamp. One round-trip per call regardless of N.
  const selectAccountsAtTimes = defineQuery({
    db,
    params: z.object({ timestamps_json: z.string() }),
    result: z.object({
      timestamp: z.iso.datetime(),
      account_id: z.string().nullable(),
    }),
    sql: `WITH fact_rows AS (
            SELECT value AS timestamp FROM json_each($timestamps_json)
          ),
          ranked AS (
            SELECT f.timestamp,
                   a.account_id,
                   ROW_NUMBER() OVER (PARTITION BY f.timestamp ORDER BY a.switched_at DESC) AS rn
            FROM fact_rows f
            LEFT JOIN account_switches a ON a.switched_at <= f.timestamp
          )
          SELECT timestamp, account_id FROM ranked WHERE rn = 1`,
  })

  const selectCount = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ count: z.number().int() }),
    sql: 'SELECT COUNT(*) AS count FROM account_switches',
  })

  const selectSwitchesInWindow = defineQuery({
    db,
    params: z.object({
      fromIso: z.iso.datetime().nullable(),
      toIso: z.iso.datetime().nullable(),
    }),
    result: AccountSwitchRowSchema,
    sql: `SELECT * FROM account_switches
          WHERE ($fromIso IS NULL OR switched_at >= $fromIso)
            AND ($toIso IS NULL OR switched_at <= $toIso)
          ORDER BY switched_at ASC`,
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
    accountsAtTimes: (opts: {
      timestampIsos: readonly string[]
    }): Map<string, string | null> => {
      // Empty input short-circuits — `json_each('[]')` works but the empty-Map
      // path avoids a needless prepared-statement call.
      if (opts.timestampIsos.length === 0) return new Map()
      const rows = selectAccountsAtTimes.all({
        timestamps_json: JSON.stringify(opts.timestampIsos),
      })
      const result = new Map<string, string | null>()
      for (const row of rows) {
        result.set(row.timestamp, row.account_id)
      }
      return result
    },
    switchesInWindow: (opts: {
      fromIso: string | null
      toIso: string | null
    }): AccountSwitchRow[] => selectSwitchesInWindow.all(opts),
    count: (): number => selectCount.one({})?.count ?? 0,
  }
}
