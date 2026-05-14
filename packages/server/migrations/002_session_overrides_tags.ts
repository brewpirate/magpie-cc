import {
  CREATE_OPS_SESSION_OVERRIDES_DDL,
  CREATE_OPS_SESSION_TAGS_DDL,
  CREATE_OPS_TAGS_DDL,
  OPS_SESSION_TAGS_INDEX_DDL,
  OPS_TAGS_INDEX_DDL,
} from '@helios/core'
import type { Migration } from 'zqlite'

/**
 * Session rename + N:N tag groups (issue #113).
 *
 * Three new tables backing a feature the sync path never touches:
 *  - `ops_session_overrides` — user-supplied session title; preferred over
 *    `sessions.title` at read time via COALESCE. Lives in a parallel table so
 *    `sync_sessions.ts`'s UPSERT can keep clobbering `sessions.title` from
 *    JSONL `ai-title` events without affecting the user override.
 *  - `ops_tags` — user-defined labels; `slug` is the case-insensitive
 *    deduplication key.
 *  - `ops_session_tags` — N:N bridge between sessions and tags.
 *
 * Idempotent: every DDL uses `IF NOT EXISTS`, so re-applying the migration on
 * an already-migrated DB is a no-op.
 */
export const sessionOverridesTags: Migration = {
  version: 2,
  up: [
    CREATE_OPS_SESSION_OVERRIDES_DDL,
    CREATE_OPS_TAGS_DDL,
    ...OPS_TAGS_INDEX_DDL,
    CREATE_OPS_SESSION_TAGS_DDL,
    ...OPS_SESSION_TAGS_INDEX_DDL,
  ],
}
