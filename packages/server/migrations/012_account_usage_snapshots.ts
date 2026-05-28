import {
  ACCOUNT_USAGE_SNAPSHOTS_INDEX_DDL,
  CREATE_ACCOUNT_USAGE_SNAPSHOTS_DDL,
} from '@helios/core'
import type { Migration } from 'zqlite'

/**
 * Creates the `account_usage_snapshots` table — a per-account time series of
 * plan-usage state (issue #306, Phase 3). Rows are written on every successful
 * upstream usage fetch (route-triggered or by the 5-minute server capture
 * loop). Idempotent (`CREATE TABLE IF NOT EXISTS`).
 */
export const accountUsageSnapshots: Migration = {
  version: 12,
  up: [
    CREATE_ACCOUNT_USAGE_SNAPSHOTS_DDL,
    ...ACCOUNT_USAGE_SNAPSHOTS_INDEX_DDL,
  ],
}
