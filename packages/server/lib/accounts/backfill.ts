import { createLogger, nowIso } from '@helios/core'
import { exists, readFile } from '@helios/core/fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { SqliteAdapter } from 'zqlite'
import { createAccountCatalog } from './catalog'
import { createAccountSwitchLog } from './switch-log'

/** Structured logger for the one-shot legacy-catalog backfill steps. */
const logger = createLogger('accounts-backfill')

/**
 * Shape of the legacy `~/.claude-switch/accounts.json` — a map of slot id →
 * metadata. `lastUsed` is read leniently (`z.string()`) because the on-disk
 * value predates our timestamp conventions; it is normalized to canonical ISO
 * (or dropped) before it reaches the row schema's `z.iso.datetime()`.
 */
const LegacyAccountsJsonSchema = z.record(
  z.string(),
  z.object({
    identifier: z.string(),
    username: z.string(),
    description: z.string(),
    lastUsed: z.string().nullable(),
  }),
)

/** Normalize a legacy `lastUsed` string to canonical ISO, or null if unusable. */
function normalizeLegacyTimestamp(value: string | null): string | null {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
}

/** Read the per-slot credentials file for an account id, or null if absent. */
async function readLegacyCredentials(
  switchDir: string,
  accountId: string,
): Promise<string | null> {
  const credsPath = join(switchDir, `account${accountId}.credentials.json`)
  if (!(await exists(credsPath))) return null
  return readFile(credsPath)
}

/**
 * One-shot migration of the legacy claude-switch catalog into the `accounts`
 * table (issue #306, Phase 1). Reads BOTH the metadata (`accounts.json`) and
 * each per-slot `account<id>.credentials.json` file, then stores everything
 * in SQLite. No-op when the table already has any rows (the migration has
 * run) or when the legacy metadata file is absent. Safe to call on every
 * boot — it self-extinguishes after the first populate, and never touches or
 * deletes the legacy files (one-way migration safety).
 *
 * @param opts.db - The catalog database.
 * @param opts.switchDir - Absolute path to `~/.claude-switch` (or its test
 *   replacement). Both `accounts.json` and `account<id>.credentials.json`
 *   files are read relative to this directory.
 * @returns The number of accounts inserted (0 if it was a no-op).
 */
export async function backfillAccountsFromJson(opts: {
  db: SqliteAdapter
  switchDir: string
}): Promise<number> {
  const { db, switchDir } = opts
  const catalog = createAccountCatalog(db)

  // Already migrated — leave the table as the source of truth.
  if (catalog.count() > 0) return 0
  const accountsJsonPath = join(switchDir, 'accounts.json')
  if (!(await exists(accountsJsonPath))) return 0

  const raw = await readFile(accountsJsonPath)
  const parsed = LegacyAccountsJsonSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) {
    logger.warn(
      { path: accountsJsonPath },
      'accounts.json failed to parse — skipping backfill',
    )
    return 0
  }

  const createdAt = nowIso()
  let insertedCount = 0
  for (const [accountId, meta] of Object.entries(parsed.data)) {
    const credentials = await readLegacyCredentials(switchDir, accountId)
    catalog.insert({
      id: accountId,
      identifier: meta.identifier,
      username: meta.username,
      description: meta.description,
      credentials,
      last_used_at: normalizeLegacyTimestamp(meta.lastUsed),
      created_at: createdAt,
      deleted_at: null,
    })
    insertedCount += 1
  }

  logger.info({ insertedCount }, 'backfilled accounts from accounts.json')
  return insertedCount
}

/**
 * Seeds the switch log with a single bootstrap row for the currently-active
 * account (issue #306, Phase 2). Without this, `accountAtTime()` would return
 * null for every fact until the operator's first dashboard switch. The
 * bootstrap row's `switched_at` is now, so facts from *before* the Phase 2
 * boundary remain unattributed (null) — there is deliberately no retroactive
 * attribution.
 *
 * No-op when the log already has rows, when there's no `active` pointer, or
 * when the active id isn't in the catalog. Idempotent across boots.
 *
 * @param opts.db - The catalog database.
 * @param opts.switchDir - Absolute path to `~/.claude-switch` (or test stand-in).
 * @returns true if a bootstrap row was inserted, false on any no-op path.
 */
export async function bootstrapActiveSwitch(opts: {
  db: SqliteAdapter
  switchDir: string
}): Promise<boolean> {
  const { db, switchDir } = opts
  const switchLog = createAccountSwitchLog(db)

  // Already have switch history — nothing to seed.
  if (switchLog.count() > 0) return false

  const activePath = join(switchDir, 'active')
  if (!(await exists(activePath))) return false
  const activeId = (await readFile(activePath)).trim()
  if (!activeId) return false

  // Only seed for an account we actually know about.
  if (!createAccountCatalog(db).get(activeId)) return false

  switchLog.appendSwitch({ account_id: activeId, previous_account_id: null })
  logger.info({ activeId }, 'bootstrapped switch log with active account')
  return true
}
