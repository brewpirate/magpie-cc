import {
  CREATE_DASHBOARD_PAGES_DDL,
  DASHBOARD_PAGES_INDEX_DDL,
} from '@magpie/core'
import type { Migration } from 'zqlite'

/**
 * Creates the `dashboard_pages` table — server-persisted, user-created
 * dashboard pages (#338 Slice 3+4). Each row is one composable page; this is
 * what moves page layouts off per-browser localStorage so they survive a
 * storage wipe and (once the dynamic route lands) support multiple named pages
 * under `/pages/$pageId`.
 *
 * Idempotent (`CREATE TABLE IF NOT EXISTS`). Append-only: existing DBs already
 * past the baseline apply only this. The single index serves the
 * `ORDER BY position` the nav/index list uses.
 */
export const dashboardPages: Migration = {
  version: 14,
  up: [CREATE_DASHBOARD_PAGES_DDL, ...DASHBOARD_PAGES_INDEX_DDL],
}
