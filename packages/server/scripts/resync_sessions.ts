#!/usr/bin/env bun
/**
 * One-shot operator script for issue #154. Restores `sessions.ended_at` to
 * its true-end semantics after the migration that split `last_event_ts` from
 * `ended_at`.
 *
 * Pre-migration, sync wrote `ended_at = MAX(event_ts)` on every event, so
 * every existing row has `ended_at` populated even when the session is
 * interactive (never had a `type:'result'` end event). Migration 005 copied
 * those values into `last_event_ts` but intentionally left `ended_at` alone
 * to avoid heuristically clobbering legitimate `claude -p` ends.
 *
 * This script:
 *   1. Wipes `jsonl_offsets` so sync re-reads every file from byte 0
 *   2. Sets `ended_at = NULL` on every session
 *   3. Runs `syncSessions` so real `type:'result'` events repopulate
 *      `ended_at`; interactive sessions stay NULL
 *
 * Idempotent — running it again is a no-op (offsets get wiped, sync re-runs,
 * same outcome). Run once per environment after deploying #154.
 */
import { execWrite } from 'zqlite'
import { getDb } from '../db'
import { syncSessions } from '../lib/sync_sessions'

const db = getDb()

execWrite(db, () => {
  db.prepare('DELETE FROM jsonl_offsets').run()
  db.prepare('UPDATE sessions SET ended_at = NULL').run()
})

const result: Awaited<ReturnType<typeof syncSessions>> = await syncSessions(db)

console.log(
  JSON.stringify(
    {
      sessionsSynced: result.sessionsSynced,
      tokenRecordsSynced: result.tokenRecordsSynced,
      toolCallsSynced: result.toolCallsSynced,
      errorCount: result.errorCount,
    },
    null,
    2,
  ),
)

const endedCount: number = (
  db
    .prepare('SELECT COUNT(*) AS n FROM sessions WHERE ended_at IS NOT NULL')
    .get() as { n: number }
).n
const lastEventCount: number = (
  db
    .prepare(
      'SELECT COUNT(*) AS n FROM sessions WHERE last_event_ts IS NOT NULL',
    )
    .get() as { n: number }
).n

console.log(
  `\nPost-resync: ${endedCount} sessions with ended_at set (real claude -p ends), ${lastEventCount} with last_event_ts set.`,
)

process.exit(0)
