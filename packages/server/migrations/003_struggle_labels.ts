import {
  CREATE_STRUGGLE_LABELS_DDL,
  STRUGGLE_LABELS_INDEX_DDL,
} from '@helios/core'
import type { Migration } from 'zqlite'

/**
 * Ground-truth labels for struggle-detection calibration. One label per
 * session (operator judgment: struggle / not-struggle / unclear). Tier 2.5
 * calibration fits the engine's weights and thresholds against these
 * labels — without them every threshold choice stays folklore.
 *
 * Idempotent: `IF NOT EXISTS` everywhere, so re-applying on a migrated DB
 * is a no-op.
 */
export const struggleLabels: Migration = {
  version: 3,
  up: [CREATE_STRUGGLE_LABELS_DDL, ...STRUGGLE_LABELS_INDEX_DDL],
}
