import { type AccountRow, AccountRowSchema, nowIso } from '@helios/core'
import { z } from 'zod'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'

/**
 * Editable-metadata slice of an account, derived from {@link AccountRowSchema}
 * so the row schema stays the single source of truth (per
 * `.claude/rules/zod-schemas.md` — derive, don't parallel-declare). Used both
 * as the `defineWrite` params and as the `updateMetadata` argument type.
 */
export const AccountMetadataUpdateSchema = AccountRowSchema.pick({
  id: true,
  identifier: true,
  username: true,
  description: true,
})
export type AccountMetadataUpdate = z.infer<typeof AccountMetadataUpdateSchema>

/**
 * Read/write surface over the `accounts` catalog table (issue #306, Phase 1).
 * Both account metadata AND OAuth credentials live here — the legacy
 * `~/.claude-switch/accounts.json` and per-slot `account<id>.credentials.json`
 * files are replaced by single-row SQLite operations validated against
 * `AccountRowSchema`. Only the live `~/.claude/.credentials.json` remains on
 * disk (the Claude CLI's read target); the switch handler writes that file
 * from the `credentials` column.
 *
 * Soft-delete clears the `credentials` column so secrets don't survive a
 * delete, while the tombstone row (id + deleted_at) keeps history references
 * resolvable for Phases 2–3.
 *
 * Bound to a single `db` at construction (like the other `defineQuery`
 * factories), so each router/loop holds its own catalog instance.
 */
export interface AccountCatalog {
  /** All non-deleted accounts, most-recently-used first. */
  list(): AccountRow[]
  /** A single non-deleted account by id, or null if absent/deleted. */
  get(id: string): AccountRow | null
  /** Total row count including soft-deleted — used by the backfill guard. */
  count(): number
  /** Insert a fully-formed row (caller sets `created_at`, `deleted_at: null`). */
  insert(account: AccountRow): void
  /** Update the editable metadata fields for an existing account. */
  updateMetadata(opts: AccountMetadataUpdate): void
  /**
   * Replace the stored OAuth credentials blob. Called on switch to preserve
   * the outgoing account's freshly-refreshed live credentials.
   */
  setCredentials(opts: { id: string; credentials: string }): void
  /**
   * Soft-delete: stamp `deleted_at = now` AND clear `credentials` so a deleted
   * account does not leave its OAuth secret at rest.
   */
  softDelete(id: string): void
  /** Stamp `last_used_at = now` (called when an account becomes active). */
  touchLastUsed(id: string): void
}

/**
 * Builds an {@link AccountCatalog} bound to `db`. One `defineQuery` /
 * `defineWrite` handle per operation, compiled once here.
 *
 * @param db - The SQLite adapter the handles bind their prepared statements to.
 */
export function createAccountCatalog(db: SqliteAdapter): AccountCatalog {
  const selectAll = defineQuery({
    db,
    params: z.object({}),
    result: AccountRowSchema,
    sql: 'SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY last_used_at DESC, created_at DESC',
  })

  const selectById = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: AccountRowSchema,
    sql: 'SELECT * FROM accounts WHERE id = $id AND deleted_at IS NULL',
  })

  // Aggregate result — a bare COUNT, nothing to derive from a row schema.
  const selectCount = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ count: z.number().int() }),
    sql: 'SELECT COUNT(*) AS count FROM accounts',
  })

  const insertRow = defineWrite({
    db,
    params: AccountRowSchema,
    sql: `INSERT INTO accounts (id, identifier, username, description, credentials, last_used_at, created_at, deleted_at)
          VALUES ($id, $identifier, $username, $description, $credentials, $last_used_at, $created_at, $deleted_at)`,
  })

  const updateMetadataRow = defineWrite({
    db,
    params: AccountMetadataUpdateSchema,
    sql: 'UPDATE accounts SET identifier = $identifier, username = $username, description = $description WHERE id = $id',
  })

  // Soft-delete + scrub credentials in one UPDATE so a delete doesn't leave
  // the OAuth blob at rest under a tombstone row.
  const softDeleteRow = defineWrite({
    db,
    params: z.object({ id: z.string(), deleted_at: z.iso.datetime() }),
    sql: 'UPDATE accounts SET deleted_at = $deleted_at, credentials = NULL WHERE id = $id',
  })

  const setCredentialsRow = defineWrite({
    db,
    params: z.object({ id: z.string(), credentials: z.string() }),
    sql: 'UPDATE accounts SET credentials = $credentials WHERE id = $id',
  })

  const touchLastUsedRow = defineWrite({
    db,
    params: z.object({ id: z.string(), last_used_at: z.iso.datetime() }),
    sql: 'UPDATE accounts SET last_used_at = $last_used_at WHERE id = $id',
  })

  return {
    list: (): AccountRow[] => selectAll.all({}),
    get: (id: string): AccountRow | null => selectById.one({ id }),
    count: (): number => selectCount.one({})?.count ?? 0,
    insert: (account: AccountRow): void => {
      insertRow.runInTransaction(account)
    },
    updateMetadata: (opts: AccountMetadataUpdate): void => {
      updateMetadataRow.runInTransaction(opts)
    },
    setCredentials: (opts: { id: string; credentials: string }): void => {
      setCredentialsRow.runInTransaction(opts)
    },
    softDelete: (id: string): void => {
      softDeleteRow.runInTransaction({ id, deleted_at: nowIso() })
    },
    touchLastUsed: (id: string): void => {
      touchLastUsedRow.runInTransaction({ id, last_used_at: nowIso() })
    },
  }
}
