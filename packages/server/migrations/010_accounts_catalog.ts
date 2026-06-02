import { CREATE_ACCOUNTS_DDL } from '@magpie/core'
import type { Migration } from 'zqlite'

/**
 * Creates the `accounts` table — the SQLite-backed catalog that replaces
 * `~/.claude-switch/accounts.json` (issue #306, Phase 1). The route layer
 * reads/writes this table instead of the JSON file; a one-shot startup
 * backfill (`backfillAccountsFromJson`) seeds it from the legacy file on the
 * first boot after this migration lands. Only metadata moves — the on-disk
 * credential artifacts are untouched.
 *
 * Idempotent (`CREATE TABLE IF NOT EXISTS`). Append-only migration: existing
 * DBs (already at schema_version ≥ 1) skip the baseline and apply this.
 */
export const accountsCatalog: Migration = {
  version: 10,
  up: [CREATE_ACCOUNTS_DDL],
}
