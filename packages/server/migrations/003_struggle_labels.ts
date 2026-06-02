import type { Migration } from 'zqlite'

/**
 * Session-level struggle labels (DROPPED in migration 004).
 *
 * Originally created a `struggle_labels` table for one judgment per session.
 * Migration 004 drops this table and replaces it with per-fire
 * `signal_labels` after the session-level granularity proved too coarse
 * for Tier 2.5 calibration.
 *
 * DDL is inlined here (rather than imported from `@magpie/core`) because
 * the source `struggle-labels.ts` module no longer exists. This migration
 * stays in the chain so previously-applied DBs report the correct
 * `schema_version` history.
 */
export const struggleLabels: Migration = {
  version: 3,
  up: [
    `CREATE TABLE IF NOT EXISTS struggle_labels (
      session_id TEXT NOT NULL,
      judgment TEXT NOT NULL,
      judged_at TEXT NOT NULL,
      notes TEXT,
      PRIMARY KEY (session_id)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_struggle_labels_judgment ON struggle_labels(judgment)',
    'CREATE INDEX IF NOT EXISTS idx_struggle_labels_judged_at ON struggle_labels(judged_at)',
  ],
}
