import { CREATE_SIGNAL_LABELS_DDL, SIGNAL_LABELS_INDEX_DDL } from '@helios/core'
import type { Migration } from 'zqlite'

/**
 * Replace the session-level `struggle_labels` table from migration 003 with
 * per-fire `signal_labels`. Session-level labels were the wrong granularity
 * for Tier 2.5 calibration — weights are per-signal, so calibration needs
 * per-fire ground truth: "when S1 fired here, was that fire correctly
 * identifying struggle?"
 *
 * Data loss: any rows captured in the brief window the old table existed
 * are intentionally discarded. The schema change made them meaningless
 * (different question being asked).
 */
export const signalLabels: Migration = {
  version: 4,
  up: [
    'DROP TABLE IF EXISTS struggle_labels',
    CREATE_SIGNAL_LABELS_DDL,
    ...SIGNAL_LABELS_INDEX_DDL,
  ],
}
