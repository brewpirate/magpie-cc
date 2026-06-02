import {
  CREATE_SESSION_GIT_BRANCHES_DDL,
  SESSION_GIT_BRANCHES_INDEX_DDL,
} from '@magpie/core'
import type { Migration } from 'zqlite'

/**
 * Adds the `session_git_branches` table for issue #178 — one row per
 * unique gitBranch value seen in a session's JSONL events. The existing
 * `sessions.git_branch` column stays as the "last-active" branch (drives
 * sorting, filtering, and the primary chip in the UI); this table holds
 * the full multi-branch history that the v5 header design surfaces with
 * "+N more" expansion.
 *
 * Idempotent — `CREATE TABLE IF NOT EXISTS` and
 * `CREATE INDEX IF NOT EXISTS`. Existing rows backfill on next sync via
 * `backfillGitBranchesIfMissing` in `sync_sessions.ts`.
 */
export const sessionGitBranches: Migration = {
  version: 7,
  up: [CREATE_SESSION_GIT_BRANCHES_DDL, ...SESSION_GIT_BRANCHES_INDEX_DDL],
}
