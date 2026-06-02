import {
  ACCOUNT_SWITCHES_INDEX_DDL,
  CREATE_ACCOUNT_SWITCHES_DDL,
} from '@magpie/core'
import type { Migration } from 'zqlite'

/**
 * Creates the `account_switches` table — the append-only switch log that
 * drives per-turn account attribution (issue #306, Phase 2). The switch
 * handler appends a row after each credential swap; the dashboard's
 * `/accounts/version` endpoint becomes `MAX(id) FROM account_switches`.
 *
 * Idempotent (`CREATE TABLE IF NOT EXISTS`). A bootstrap row recording the
 * currently-active account is inserted by the server's startup backfill —
 * not here — so the migration stays a pure schema operation.
 */
export const accountSwitches: Migration = {
  version: 11,
  up: [CREATE_ACCOUNT_SWITCHES_DDL, ...ACCOUNT_SWITCHES_INDEX_DDL],
}
