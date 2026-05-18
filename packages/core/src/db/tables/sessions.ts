import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  zodToSqliteDDL,
  zSqliteBool,
} from 'zqlite'

/**
 * Row schema for the `sessions` table. Populated by JSONL ingest from the
 * Claude Code session files on disk. One row per top-level session.
 */
export const SessionRowSchema = z.object({
  session_id: z.string(),
  source: z.string().default('ide'),
  cwd: z.string().nullable(),
  git_branch: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  /**
   * MAX of event timestamps observed in this session's JSONL so far. Tracks
   * "last activity" for live sessions where `ended_at` is null. Separated
   * from `ended_at` (issue #154) — previously the sync set `ended_at` from
   * MAX(ts) on every event, which made every live interactive session look
   * ended. Now `ended_at` reflects only true end signals (currently only
   * `type:'result'` events from `claude -p`); `last_event_ts` covers the
   * "when did this session last move" query.
   */
  last_event_ts: z.iso.datetime().nullable(),
  input_tokens: z.number().int().default(0),
  output_tokens: z.number().int().default(0),
  cache_read_tokens: z.number().int().default(0),
  cache_create_tokens: z.number().int().default(0),
  total_tokens: z.number().int().default(0),
  effective_tokens: z.number().int().default(0),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  error_count: z.number().int().default(0),
  rate_limit_hit: zSqliteBool(0),
  stop_reason: z.string().nullable(),
  title: z.string().nullable(),
  synced_at: z.iso.datetime(),
})

export type SessionRow = z.infer<typeof SessionRowSchema>

export const SessionRowInsertSchema = createInsertSchema(SessionRowSchema)
export const SessionRowUpdateSchema = createUpdateSchema(
  SessionRowSchema,
).extend({
  session_id: z.string(),
})

export const CREATE_SESSIONS_DDL = zodToSqliteDDL({
  table: 'sessions',
  schema: SessionRowSchema,
  primaryKey: ['session_id'],
})

export const SESSIONS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_cwd ON sessions(cwd)',
]
