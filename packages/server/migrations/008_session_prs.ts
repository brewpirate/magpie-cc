import { CREATE_SESSION_PRS_DDL, SESSION_PRS_INDEX_DDL } from '@helios/core'
import type { Migration } from 'zqlite'

/**
 * Adds the `session_prs` table for issue #179 — one row per unique pull
 * request a session referenced via JSONL `pr-link` events (`prNumber` /
 * `prRepository` / `prUrl`). Surfaced in the v5 header's PRs facts row
 * as state-less `#NNN` pills.
 *
 * Idempotent — `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT
 * EXISTS`. Existing rows backfill on next sync via
 * `backfillPrsIfMissing` in `sync_sessions.ts`.
 */
export const sessionPrs: Migration = {
  version: 8,
  up: [CREATE_SESSION_PRS_DDL, ...SESSION_PRS_INDEX_DDL],
}
