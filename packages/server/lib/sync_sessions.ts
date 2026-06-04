import { join, resolve } from 'node:path'
import {
  createLogger,
  errorMessage,
  ForkedFromSchema,
  nowIso,
  SessionRowSchema,
  TokenUsageDaySchema,
} from '@magpie/core'
import {
  listEntriesSync,
  readBytesRangeSync,
  readFileSync,
  statSync,
} from '@magpie/core/fs'
import { z } from 'zod'
import {
  defineQuery,
  execWrite,
  type QueryHandle,
  type SqliteAdapter,
} from 'zqlite'
import { config } from '../config'
import { getDb } from '../db'
import { localDayString } from './daybucket'
import { CountRowSchema } from './queries/common'

/**
 * Reused decoder for byte-range → UTF-8 string conversion. Uint8Array
 * has no `.toString('utf8', start, end)` — that's Buffer-specific.
 */
const utf8Decoder = new TextDecoder()

const OffsetRowSchema = z.object({
  offset: z.number().int(),
  mtime: z.number(),
})

const SessionGateRowSchema = z.object({
  ended_at: z.iso.datetime().nullable(),
  last_event_ts: z.iso.datetime().nullable(),
})

/**
 * Row shape for the `SELECT 1 AS exists_row` sentinel checks the backfill
 * helpers use to decide whether they have work to do for a given session.
 */
const SentinelGateRowSchema = z.object({ exists_row: z.number().int() })

const SessionIdParamsSchema = z.object({ session_id: z.string() })

const FullPathParamsSchema = z.object({ path: z.string() })

const UpdateForkLineageParamsSchema = z.object({
  session_id: z.string(),
  forked_from_session_id: z.string(),
  forked_from_message_uuid: z.string(),
})

const UpsertGitBranchParamsSchema = z.object({
  session_id: z.string(),
  git_branch: z.string(),
  first_seen_at: z.string(),
  last_seen_at: z.string(),
})

const SetGitBranchActiveParamsSchema = z.object({
  session_id: z.string(),
  git_branch: z.string(),
})

const UpsertSessionPrParamsSchema = z.object({
  session_id: z.string(),
  pr_repository: z.string(),
  pr_number: z.number().int(),
  pr_url: z.string(),
  first_seen_at: z.string(),
})

const UpdateLifecycleCountsParamsSchema = z.object({
  session_id: z.string(),
  resume_count: z.number().int(),
  compact_count: z.number().int(),
  clear_count: z.number().int(),
})

/**
 * 26-column session upsert. Mirrors the original INSERT … ON CONFLICT …
 * DO UPDATE statement at the main accumulator's write step. Field order
 * here matches the SQL VALUES clause to keep cross-reference easy when
 * the schema evolves.
 */
const UpsertSessionParamsSchema = z.object({
  session_id: z.string(),
  source: z.string(),
  cwd: z.string().nullable(),
  git_branch: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  last_event_ts: z.string().nullable(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().nullable(),
  error_count: z.number().int(),
  rate_limit_hit: z.number().int(),
  stop_reason: z.string().nullable(),
  title: z.string().nullable(),
  forked_from_session_id: z.string().nullable(),
  forked_from_message_uuid: z.string().nullable(),
  resume_count: z.number().int(),
  compact_count: z.number().int(),
  clear_count: z.number().int(),
  synced_at: z.string(),
})

/**
 * The upsert binds exactly the columns of one token-usage-day row, so the
 * bind-params schema IS the canonical {@link TokenUsageDaySchema} from
 * `@magpie/core` (the same shape the `/usage/tokens` endpoint returns). Aliased
 * rather than re-declared so a new token dimension lands in both at once.
 */
const UpsertTokenUsageParamsSchema: typeof TokenUsageDaySchema =
  TokenUsageDaySchema

const UpsertToolCallParamsSchema = z.object({
  session_id: z.string(),
  tool_use_id: z.string(),
  tool_name: z.string(),
  timestamp: z.iso.datetime(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})

const UpsertJsonlOffsetParamsSchema = z.object({
  path: z.string(),
  offset: z.number().int(),
  mtime: z.number(),
  session_id: z.string(),
})

/**
 * The full set of prepared statements `sync_sessions.ts` needs. Built once
 * per {@link SqliteAdapter} and cached in {@link queryCache} (a `WeakMap`)
 * so callers — the syncSessions main loop and each backfill helper — share
 * one prepared statement per `db` instance, mirroring the same per-db
 * caching pattern used in `queries/session-stats.ts`.
 */
interface SyncSessionsQueries {
  findForkLineageNeedsBackfill: QueryHandle<
    typeof SessionIdParamsSchema,
    typeof SentinelGateRowSchema
  >
  updateForkLineage: QueryHandle<
    typeof UpdateForkLineageParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  findGitBranchesNeedsBackfill: QueryHandle<
    typeof SessionIdParamsSchema,
    typeof SentinelGateRowSchema
  >
  upsertGitBranch: QueryHandle<
    typeof UpsertGitBranchParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  setGitBranchActive: QueryHandle<
    typeof SetGitBranchActiveParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  updateSessionGitBranchIfDifferent: QueryHandle<
    typeof SetGitBranchActiveParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  findPrsNeedsBackfill: QueryHandle<
    typeof SessionIdParamsSchema,
    typeof SentinelGateRowSchema
  >
  upsertSessionPr: QueryHandle<
    typeof UpsertSessionPrParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  markPrsScanned: QueryHandle<
    typeof SessionIdParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  findLifecycleNeedsBackfill: QueryHandle<
    typeof SessionIdParamsSchema,
    typeof SentinelGateRowSchema
  >
  updateLifecycleCounts: QueryHandle<
    typeof UpdateLifecycleCountsParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  findJsonlOffset: QueryHandle<
    typeof FullPathParamsSchema,
    typeof OffsetRowSchema
  >
  findSessionGateRow: QueryHandle<
    typeof SessionIdParamsSchema,
    typeof SessionGateRowSchema
  >
  findSessionRow: QueryHandle<
    typeof SessionIdParamsSchema,
    typeof SessionRowSchema
  >
  upsertSession: QueryHandle<
    typeof UpsertSessionParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  upsertTokenUsage: QueryHandle<
    typeof UpsertTokenUsageParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  markPrsAndLifecycleScanned: QueryHandle<
    typeof SessionIdParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  upsertToolCall: QueryHandle<
    typeof UpsertToolCallParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  upsertJsonlOffset: QueryHandle<
    typeof UpsertJsonlOffsetParamsSchema,
    z.ZodObject<Record<string, never>>
  >
  countAllSessions: QueryHandle<
    z.ZodObject<Record<string, never>>,
    typeof CountRowSchema
  >
}

const EmptyParamsSchema = z.object({})
const EmptyResultSchema = z.object({})

/**
 * Construct every prepared-statement handle the sync pass needs for one `db`.
 * Called once per database and memoised by {@link getSyncSessionsQueries} — the
 * returned bundle of handles is reused across sync runs so statements are
 * prepared once, not per call.
 */
function buildSyncSessionsQueries(db: SqliteAdapter): SyncSessionsQueries {
  return {
    findForkLineageNeedsBackfill: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: SentinelGateRowSchema,
      sql: 'SELECT 1 AS exists_row FROM sessions WHERE session_id = $session_id AND forked_from_session_id IS NULL',
    }),
    updateForkLineage: defineQuery({
      db,
      params: UpdateForkLineageParamsSchema,
      result: EmptyResultSchema,
      sql: `UPDATE sessions
            SET forked_from_session_id = $forked_from_session_id,
                forked_from_message_uuid = $forked_from_message_uuid
            WHERE session_id = $session_id
              AND forked_from_session_id IS NULL`,
    }),
    findGitBranchesNeedsBackfill: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: SentinelGateRowSchema,
      sql: `SELECT 1 AS exists_row FROM sessions s
            WHERE s.session_id = $session_id
              AND s.git_branch IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM session_git_branches b WHERE b.session_id = s.session_id
              )`,
    }),
    upsertGitBranch: defineQuery({
      db,
      params: UpsertGitBranchParamsSchema,
      result: EmptyResultSchema,
      sql: `INSERT INTO session_git_branches
              (session_id, git_branch, first_seen_at, last_seen_at, is_last_active)
            VALUES ($session_id, $git_branch, $first_seen_at, $last_seen_at, 0)
            ON CONFLICT(session_id, git_branch) DO UPDATE SET
              first_seen_at = MIN(first_seen_at, excluded.first_seen_at),
              last_seen_at  = MAX(last_seen_at,  excluded.last_seen_at)`,
    }),
    setGitBranchActive: defineQuery({
      db,
      params: SetGitBranchActiveParamsSchema,
      result: EmptyResultSchema,
      sql: `UPDATE session_git_branches
            SET is_last_active = CASE WHEN git_branch = $git_branch THEN 1 ELSE 0 END
            WHERE session_id = $session_id`,
    }),
    // Correct `sessions.git_branch` for pre-007 rows that captured the
    // first-sight value instead of the last-sight one. The `git_branch !=
    // $git_branch` guard makes the write a no-op when the column already
    // matches, so the gate doesn't bounce the same row on every sync.
    updateSessionGitBranchIfDifferent: defineQuery({
      db,
      params: SetGitBranchActiveParamsSchema,
      result: EmptyResultSchema,
      sql: `UPDATE sessions
            SET git_branch = $git_branch
            WHERE session_id = $session_id
              AND git_branch IS NOT NULL
              AND git_branch != $git_branch`,
    }),
    findPrsNeedsBackfill: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: SentinelGateRowSchema,
      sql: 'SELECT 1 AS exists_row FROM sessions WHERE session_id = $session_id AND prs_scanned = 0',
    }),
    upsertSessionPr: defineQuery({
      db,
      params: UpsertSessionPrParamsSchema,
      result: EmptyResultSchema,
      sql: `INSERT INTO session_prs
              (session_id, pr_repository, pr_number, pr_url, first_seen_at)
            VALUES ($session_id, $pr_repository, $pr_number, $pr_url, $first_seen_at)
            ON CONFLICT(session_id, pr_repository, pr_number) DO NOTHING`,
    }),
    markPrsScanned: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: EmptyResultSchema,
      sql: 'UPDATE sessions SET prs_scanned = 1 WHERE session_id = $session_id',
    }),
    findLifecycleNeedsBackfill: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: SentinelGateRowSchema,
      sql: 'SELECT 1 AS exists_row FROM sessions WHERE session_id = $session_id AND lifecycle_scanned = 0',
    }),
    updateLifecycleCounts: defineQuery({
      db,
      params: UpdateLifecycleCountsParamsSchema,
      result: EmptyResultSchema,
      sql: `UPDATE sessions
            SET resume_count = $resume_count,
                compact_count = $compact_count,
                clear_count = $clear_count,
                lifecycle_scanned = 1
            WHERE session_id = $session_id`,
    }),
    findJsonlOffset: defineQuery({
      db,
      params: FullPathParamsSchema,
      result: OffsetRowSchema,
      sql: 'SELECT offset, mtime FROM jsonl_offsets WHERE path = $path',
    }),
    findSessionGateRow: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: SessionGateRowSchema,
      sql: 'SELECT ended_at, last_event_ts FROM sessions WHERE session_id = $session_id',
    }),
    findSessionRow: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: SessionRowSchema,
      sql: 'SELECT * FROM sessions WHERE session_id = $session_id',
    }),
    upsertSession: defineQuery({
      db,
      params: UpsertSessionParamsSchema,
      result: EmptyResultSchema,
      sql: `INSERT INTO sessions (
              session_id, source, cwd, git_branch, model, started_at, ended_at, last_event_ts,
              input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
              total_tokens, effective_tokens, cost_usd, duration_ms, error_count,
              rate_limit_hit, stop_reason, title,
              forked_from_session_id, forked_from_message_uuid,
              resume_count, compact_count, clear_count,
              synced_at
            ) VALUES (
              $session_id, $source, $cwd, $git_branch, $model, $started_at, $ended_at, $last_event_ts,
              $input_tokens, $output_tokens, $cache_read_tokens, $cache_create_tokens,
              $total_tokens, $effective_tokens, $cost_usd, $duration_ms, $error_count,
              $rate_limit_hit, $stop_reason, $title,
              $forked_from_session_id, $forked_from_message_uuid,
              $resume_count, $compact_count, $clear_count,
              $synced_at
            )
            ON CONFLICT(session_id) DO UPDATE SET
              -- source is unconditional because every writer normalises to
              -- 'ide'. If a future provisioner sets a different value the
              -- placeholder protection here will need the same CASE WHEN
              -- backstop that cwd got in #155.
              source = excluded.source,
              -- Placeholder rows from #155 set cwd before any JSONL exists.
              -- Preserve it if a later sync encounters a partial JSONL whose
              -- first events lack a cwd field — matches the ended_at /
              -- stop_reason / title preservation pattern below.
              cwd = CASE WHEN excluded.cwd IS NOT NULL THEN excluded.cwd ELSE sessions.cwd END,
              git_branch = excluded.git_branch,
              model = excluded.model,
              started_at = excluded.started_at,
              ended_at = CASE WHEN excluded.ended_at IS NOT NULL THEN excluded.ended_at ELSE sessions.ended_at END,
              last_event_ts = excluded.last_event_ts,
              input_tokens = excluded.input_tokens,
              output_tokens = excluded.output_tokens,
              cache_read_tokens = excluded.cache_read_tokens,
              cache_create_tokens = excluded.cache_create_tokens,
              total_tokens = excluded.total_tokens,
              effective_tokens = excluded.effective_tokens,
              cost_usd = excluded.cost_usd,
              duration_ms = excluded.duration_ms,
              error_count = excluded.error_count,
              rate_limit_hit = excluded.rate_limit_hit,
              stop_reason = CASE WHEN excluded.stop_reason IS NOT NULL THEN excluded.stop_reason ELSE sessions.stop_reason END,
              title = CASE WHEN excluded.title IS NOT NULL THEN excluded.title ELSE sessions.title END,
              -- Fork provenance is immutable once set: a session's root never
              -- changes mid-life. Preserve any existing non-NULL value so an
              -- incremental sync that reads past the copied prefix (where
              -- forkedFrom no longer appears on each line) doesn't NULL it
              -- out. Issue #175.
              forked_from_session_id = CASE WHEN excluded.forked_from_session_id IS NOT NULL THEN excluded.forked_from_session_id ELSE sessions.forked_from_session_id END,
              forked_from_message_uuid = CASE WHEN excluded.forked_from_message_uuid IS NOT NULL THEN excluded.forked_from_message_uuid ELSE sessions.forked_from_message_uuid END,
              -- Lifecycle counters (issue #176). Always write — the
              -- accumulator reconstructs from the existing row + tails new
              -- events, so excluded.* already contains the cumulative
              -- total, never a delta to add.
              resume_count = excluded.resume_count,
              compact_count = excluded.compact_count,
              clear_count = excluded.clear_count,
              synced_at = excluded.synced_at`,
    }),
    upsertTokenUsage: defineQuery({
      db,
      params: UpsertTokenUsageParamsSchema,
      result: EmptyResultSchema,
      sql: `INSERT INTO token_usage (date, model, source, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens)
            VALUES ($date, $model, $source, $input_tokens, $output_tokens, $cache_read_tokens, $cache_create_tokens)
            ON CONFLICT(date, model, source) DO UPDATE SET
              input_tokens = input_tokens + excluded.input_tokens,
              output_tokens = output_tokens + excluded.output_tokens,
              cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens,
              cache_create_tokens = cache_create_tokens + excluded.cache_create_tokens`,
    }),
    markPrsAndLifecycleScanned: defineQuery({
      db,
      params: SessionIdParamsSchema,
      result: EmptyResultSchema,
      sql: 'UPDATE sessions SET prs_scanned = 1, lifecycle_scanned = 1 WHERE session_id = $session_id',
    }),
    upsertToolCall: defineQuery({
      db,
      params: UpsertToolCallParamsSchema,
      result: EmptyResultSchema,
      sql: `INSERT OR REPLACE INTO tool_calls
              (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
            VALUES ($session_id, $tool_use_id, $tool_name, $timestamp, $duration_ms, $error)`,
    }),
    upsertJsonlOffset: defineQuery({
      db,
      params: UpsertJsonlOffsetParamsSchema,
      result: EmptyResultSchema,
      sql: `INSERT OR REPLACE INTO jsonl_offsets (path, offset, mtime, session_id)
            VALUES ($path, $offset, $mtime, $session_id)`,
    }),
    countAllSessions: defineQuery({
      db,
      params: EmptyParamsSchema,
      result: CountRowSchema,
      sql: 'SELECT COUNT(*) AS count FROM sessions',
    }),
  }
}

/**
 * Per-database query cache. Tests spin up a fresh in-memory `Database` for
 * each test, so each `db` gets its own set of prepared statements that
 * vanish with the database. `WeakMap` keeps the cache GC-able when the
 * caller drops its db reference.
 */
const queryCache = new WeakMap<SqliteAdapter, SyncSessionsQueries>()

/**
 * Return the cached query bundle for `db`, building it on first use. The
 * {@link queryCache} WeakMap keys on the db so a fresh in-memory test database
 * gets its own statements (and they're GC'd when the db is dropped).
 */
function getSyncSessionsQueries(db: SqliteAdapter): SyncSessionsQueries {
  let queries = queryCache.get(db)
  if (!queries) {
    queries = buildSyncSessionsQueries(db)
    queryCache.set(db, queries)
  }
  return queries
}

/** Module logger for the session-JSONL incremental sync pass. */
const logger = createLogger('sync-sessions')

/** Upper bound on a believable tool-call duration; computed durations above this (or negative) are treated as `null` rather than recorded. */
const TEN_MINUTES_MS = 10 * 60 * 1000

const SyncErrorSchema = z.object({
  file: z.string(),
  message: z.string(),
})

/**
 * Result of a {@link syncSessions} run. Persisted to `system_state` under
 * `last_sync_result` by the background loop in `index.ts` so that operators
 * (and the future dashboard) can see whether the sync is healthy without
 * tailing logs.
 */
export const SyncResultSchema = z.object({
  sessionsSynced: z.number().int().nonnegative(),
  tokenRecordsSynced: z.number().int().nonnegative(),
  toolCallsSynced: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  errors: z.array(SyncErrorSchema),
})
export type SyncResult = z.infer<typeof SyncResultSchema>

/**
 * In-flight `tool_use` awaiting its matching `tool_result`, held in the
 * accumulator's `toolUseMap` keyed by tool_use_id. Stashes the tool name and
 * start timestamp so the duration can be computed when the result arrives.
 */
interface ToolUseStash {
  name: string
  timestamp: string
}

/**
 * A completed tool call ready to persist into `tool_calls` — the result of
 * pairing a stashed `tool_use` with its `tool_result`. `durationMs` is null
 * when the gap was implausible (see {@link TEN_MINUTES_MS}); `error` is null on
 * success.
 */
interface ToolCallRecord {
  sessionId: string
  toolUseId: string
  toolName: string
  timestamp: string
  durationMs: number | null
  error: string | null
}

/**
 * Mutable running total for one session as {@link accumulateLines} walks its
 * JSONL events. Holds every field that gets upserted into `sessions` plus the
 * side-tables it fans out to (git branches, PRs, token-by-day, in-flight tool
 * uses). Built fresh via {@link emptyAccum} or rehydrated from the existing DB
 * row so an incremental sync resumes from where the last one stopped.
 */
interface SessionAccum {
  sessionId: string
  source: string
  cwd: string | null
  gitBranch: string | null
  model: string | null
  startedAt: string | null
  /**
   * MAX of event timestamps seen so far. Was previously `endedAt`, but that
   * conflated "last activity" with "session is over" — issue #154. Always
   * advances per event; never indicates the session ended.
   */
  lastEventTs: string | null
  /**
   * True end-of-session timestamp. Set only by signals that mean "this
   * session won't produce more events" — today only `type:'result'` events
   * from `claude -p`. Stays null for interactive sessions until an
   * explicit end marker is added (future work, not P1).
   */
  resultEndedAt: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreateTokens: number
  costUsd: number | null
  durationMs: number | null
  errorCount: number
  rateLimitHit: number
  stopReason: string | null
  title: string | null
  /**
   * Root session id captured from `forkedFrom.sessionId`. Set once on first
   * sight; later lines reaffirm the same value (every copied line carries
   * it). Issue #175.
   */
  forkedFromSessionId: string | null
  /** Branch-point message uuid in the root session. Issue #175. */
  forkedFromMessageUuid: string | null
  /**
   * Every unique `gitBranch` value seen, with first/last timestamps.
   * Persisted into `session_git_branches` at upsert time. Issue #178.
   * `accumulator.gitBranch` (singular) remains the **last** value seen — drives
   * the existing `sessions.git_branch` column and the primary chip in the
   * UI.
   */
  gitBranchesSeen: Map<string, { firstTs: string; lastTs: string }>
  /**
   * Unique pull requests referenced via `pr-link` events, keyed by
   * `${repository}#${number}`. Persisted into `session_prs` at upsert
   * time. Issue #179.
   */
  prsSeen: Map<
    string,
    { repository: string; number: number; url: string; firstTs: string }
  >
  /**
   * Within-session lifecycle counts (issue #176). Each fires once per
   * matching `attachment.hookEvent === 'SessionStart'` event with the
   * appropriate `hookName` suffix. The bare unsuffixed `SessionStart`
   * fires on every session start regardless and isn't counted — it
   * carries no signal on its own.
   */
  resumeCount: number
  compactCount: number
  clearCount: number
  toolUseMap: Map<string, ToolUseStash>
  // daily rollup: key = "date|model"
  tokensByDay: Map<
    string,
    { input: number; output: number; cacheRead: number; cacheCreate: number }
  >
}

/**
 * Build a zeroed {@link SessionAccum} for a session id — the starting state
 * before any JSONL events are folded in. `source` defaults to 'ide' because
 * every writer normalises to it (see the upsert comment).
 */
function emptyAccum(sessionId: string): SessionAccum {
  return {
    sessionId,
    source: 'ide',
    cwd: null,
    gitBranch: null,
    model: null,
    startedAt: null,
    lastEventTs: null,
    resultEndedAt: null,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreateTokens: 0,
    costUsd: null,
    durationMs: null,
    errorCount: 0,
    rateLimitHit: 0,
    stopReason: null,
    title: null,
    forkedFromSessionId: null,
    forkedFromMessageUuid: null,
    gitBranchesSeen: new Map(),
    prsSeen: new Map(),
    resumeCount: 0,
    compactCount: 0,
    clearCount: 0,
    toolUseMap: new Map(),
    tokensByDay: new Map(),
  }
}

/**
 * Local-timezone `YYYY-MM-DD` bucket for an ISO timestamp — the key used for
 * the per-day token rollup. Local (not UTC) so a day boundary matches the
 * operator's wall clock.
 */
function localDateOf(iso: string): string {
  return localDayString(new Date(iso))
}

/** Input bag for {@link accumulateLines}: the session id, the raw JSONL lines to fold in, and the accumulator they mutate. */
interface AccumulateLinesOpts {
  sessionId: string
  lines: string[]
  accumulator: SessionAccum
}

/** Return value of {@link accumulateLines}: tool-call records the caller must persist, plus a count of malformed lines that were skipped. */
interface AccumulateLinesResult {
  toolCalls: ToolCallRecord[]
  parseErrorCount: number
}

/**
 * Pure accumulator step: walks JSONL event lines, mutates `accumulator` with rolled-up
 * session/token state, and returns any tool_call records discovered (caller
 * persists them) plus a count of malformed lines that were skipped. Has no DB
 * dependency so it can be unit-tested with a plain string array.
 */
export function accumulateLines(
  opts: AccumulateLinesOpts,
): AccumulateLinesResult {
  const { sessionId, lines, accumulator } = opts
  const toolCalls: ToolCallRecord[] = []
  let parseErrorCount = 0

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    let event: Record<string, unknown>
    try {
      event = JSON.parse(line) as Record<string, unknown>
    } catch {
      parseErrorCount++
      continue
    }

    const type = event.type as string | undefined
    const rawTs = event.timestamp as string | undefined
    const timestamp = rawTs ?? new Date().toISOString()

    // Only use real timestamps for start/last-event bounds — synthetic fallback
    // timestamps (e.g. last-prompt events that lack a timestamp field) would
    // corrupt these values.
    if (rawTs) {
      if (!accumulator.startedAt || timestamp < accumulator.startedAt)
        accumulator.startedAt = timestamp
      if (!accumulator.lastEventTs || timestamp > accumulator.lastEventTs)
        accumulator.lastEventTs = timestamp
    }
    if (event.cwd && !accumulator.cwd) accumulator.cwd = event.cwd as string
    // Multi-branch tracking (issue #178). `accumulator.gitBranch` switches from
    // first-sight to last-sight semantics so it ends up as whichever
    // branch the user's terminal showed at session end — drives the
    // existing single `sessions.git_branch` column. The `gitBranchesSeen`
    // map records first/last timestamps for every unique value so the
    // sync can emit one row per branch into `session_git_branches`.
    if (event.gitBranch) {
      const branchName = event.gitBranch as string
      accumulator.gitBranch = branchName
      const existing = accumulator.gitBranchesSeen.get(branchName)
      if (existing === undefined) {
        accumulator.gitBranchesSeen.set(branchName, {
          firstTs: timestamp,
          lastTs: timestamp,
        })
      } else {
        if (timestamp < existing.firstTs) existing.firstTs = timestamp
        if (timestamp > existing.lastTs) existing.lastTs = timestamp
      }
    }

    // Fork provenance (issue #175). `forkedFrom` is present on every line
    // copied from the root session at branch time; new-to-branch lines omit
    // it. Capture once; tolerate malformed values silently — the field is
    // metadata, not load-bearing for the rest of the accumulator.
    if (accumulator.forkedFromSessionId === null && event.forkedFrom != null) {
      const parsed = ForkedFromSchema.safeParse(event.forkedFrom)
      if (parsed.success) {
        accumulator.forkedFromSessionId = parsed.data.sessionId
        accumulator.forkedFromMessageUuid = parsed.data.messageUuid
      }
    }

    if (type === 'assistant') {
      const message = event.message as Record<string, unknown> | undefined
      if (!message) continue

      if (message.model && !accumulator.model)
        accumulator.model = message.model as string

      const usage = message.usage as Record<string, number> | undefined
      if (usage) {
        const inputTokens = Number(usage.input_tokens ?? 0)
        const outputTokens = Number(usage.output_tokens ?? 0)
        const cacheReadTokens = Number(usage.cache_read_input_tokens ?? 0)
        const cacheCreateTokens = Number(usage.cache_creation_input_tokens ?? 0)
        accumulator.inputTokens += inputTokens
        accumulator.outputTokens += outputTokens
        accumulator.cacheReadTokens += cacheReadTokens
        accumulator.cacheCreateTokens += cacheCreateTokens

        const day = localDateOf(timestamp)
        const model =
          (message.model as string) ?? accumulator.model ?? 'unknown'
        const key = `${day}|${model}`
        const existing = accumulator.tokensByDay.get(key) ?? {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheCreate: 0,
        }
        existing.input += inputTokens
        existing.output += outputTokens
        existing.cacheRead += cacheReadTokens
        existing.cacheCreate += cacheCreateTokens
        accumulator.tokensByDay.set(key, existing)
      }

      // tool_use blocks inside content
      const content = message.content as
        | Array<Record<string, unknown>>
        | undefined
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_use') {
            const id = block.id as string
            const name = block.name as string
            if (id && name) accumulator.toolUseMap.set(id, { name, timestamp })
          }
        }
      }

      // check for rate limit in stop_reason or stop_details
      const stopReason = message.stop_reason as string | undefined
      if (stopReason === 'rate_limit') accumulator.rateLimitHit = 1
    } else if (type === 'user') {
      const message = event.message as Record<string, unknown> | undefined
      if (!message) continue
      const content = message.content as
        | Array<Record<string, unknown>>
        | undefined
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_result') {
            const toolUseId = block.tool_use_id as string | undefined
            if (!toolUseId) continue
            const stash = accumulator.toolUseMap.get(toolUseId)
            if (stash) {
              const startTs = new Date(stash.timestamp).getTime()
              const endTs = new Date(timestamp).getTime()
              let durationMs: number | null = endTs - startTs
              if (durationMs < 0 || durationMs > TEN_MINUTES_MS)
                durationMs = null

              const isError = block.is_error === true ? 1 : 0
              const errorContent = isError
                ? JSON.stringify(block.content).slice(0, 500)
                : null

              toolCalls.push({
                sessionId,
                toolUseId,
                toolName: stash.name,
                timestamp: stash.timestamp,
                durationMs,
                error: errorContent,
              })

              if (isError !== 0) accumulator.errorCount++
              accumulator.toolUseMap.delete(toolUseId) // matched
            }
          }
        }
      }
    } else if (type === 'result') {
      // claude -p session-end event
      accumulator.costUsd = Number(event.total_cost_usd ?? NaN) || null
      accumulator.durationMs = Number(event.duration_ms ?? NaN) || null
      accumulator.stopReason = (event.stop_reason as string) ?? null
      if (event.is_error === true) accumulator.errorCount++
      const endedAt = event.ended_at as string | undefined
      if (endedAt) accumulator.resultEndedAt = endedAt
    } else if (type === 'ai-title') {
      accumulator.title = (event.title as string) ?? null
    } else if (type === 'pr-link') {
      // PR reference (issue #179). Keyed by repo#number so the same PR
      // linked twice in a session collapses to one row; first-seen
      // timestamp wins.
      const repository = event.prRepository
      const number = event.prNumber
      const url = event.prUrl
      if (
        typeof repository === 'string' &&
        typeof number === 'number' &&
        typeof url === 'string'
      ) {
        const key = `${repository}#${number}`
        if (!accumulator.prsSeen.has(key)) {
          accumulator.prsSeen.set(key, {
            repository,
            number,
            url,
            firstTs: timestamp,
          })
        }
      }
    } else if (type === 'attachment') {
      // Within-session lifecycle counters (issue #176). The `SessionStart`
      // hook fires with subtype suffixes — `:resume`, `:compact`, `:clear`
      // — each time the user resumes / compacts / clears the session. The
      // bare unsuffixed `SessionStart` is intentionally ignored; it fires
      // on every session start and carries no signal on its own.
      const attachment = event.attachment as
        | { hookEvent?: unknown; hookName?: unknown }
        | undefined
      if (attachment?.hookEvent === 'SessionStart') {
        const hookName = attachment.hookName
        if (hookName === 'SessionStart:resume') accumulator.resumeCount++
        else if (hookName === 'SessionStart:compact') accumulator.compactCount++
        else if (hookName === 'SessionStart:clear') accumulator.clearCount++
      }
    }
  }

  return { toolCalls, parseErrorCount }
}

/**
 * First 8 KB is more than enough to span line 0 in every Claude JSONL we've
 * inspected — the first hook-event line is typically a few KB; reading
 * further wastes IO. If line 0 ever grows beyond this we'll see it in the
 * log message below and bump the constant.
 */
const FORK_BACKFILL_HEAD_BYTES = 8 * 1024

/**
 * Reads a file's full contents as UTF-8. Returns null on any IO error
 * (missing file, permission denied, mid-read failure) — callers treat
 * null as "skip this file this cycle." Extracted from the three
 * full-file backfill helpers per `broken-windows.md`'s "extract at #3"
 * DRY rule — the open/stat/alloc/read/close dance was duplicated across
 * #175, #178, and #179 backfills.
 */
function readFullFile(path: string): string | null {
  try {
    return readFileSync(path)
  } catch {
    return null
  }
}

/**
 * One-shot backfill for `sessions.forked_from_*` on rows that pre-date
 * migration 006 (issue #175). Reads the first {@link FORK_BACKFILL_HEAD_BYTES}
 * bytes of the JSONL, parses line 0 for the top-level `forkedFrom` object,
 * and writes the two columns when present.
 *
 * Self-extinguishing: gated on `forked_from_session_id IS NULL`, so once a
 * row is updated (or proven to be a root with no provenance) the SELECT
 * returns nothing and the helper short-circuits with no IO.
 *
 * Errors swallowed silently — the field is metadata, not load-bearing.
 */
function backfillForkLineageIfMissing(opts: {
  db: SqliteAdapter
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const queries = getSyncSessionsQueries(db)
  const needsBackfill = queries.findForkLineageNeedsBackfill.one({
    session_id: sessionId,
  })
  if (!needsBackfill) return

  let buf: Uint8Array
  try {
    buf = readBytesRangeSync(fullPath, 0, FORK_BACKFILL_HEAD_BYTES)
  } catch {
    return
  }
  if (buf.length === 0) return

  const firstNewline = buf.indexOf(0x0a, 0)
  const end = firstNewline === -1 ? buf.length : firstNewline
  const line = utf8Decoder.decode(buf.subarray(0, end)).trim()
  if (!line) return

  let event: Record<string, unknown>
  try {
    event = JSON.parse(line) as Record<string, unknown>
  } catch {
    return
  }
  if (event.forkedFrom == null) return
  const parsed = ForkedFromSchema.safeParse(event.forkedFrom)
  if (!parsed.success) return

  execWrite(db, () => {
    queries.updateForkLineage.run({
      session_id: sessionId,
      forked_from_session_id: parsed.data.sessionId,
      forked_from_message_uuid: parsed.data.messageUuid,
    })
  })
  logger.debug(
    { sessionId, root: parsed.data.sessionId },
    'fork lineage backfilled',
  )
}

/**
 * One-shot backfill for `session_git_branches` on rows that pre-date
 * migration 007 (issue #178). The mtime gate correctly skips files that
 * haven't changed, but sessions synced before this migration have zero
 * rows in `session_git_branches` despite their JSONL holding every
 * `gitBranch` value seen.
 *
 * Self-extinguishing: gated on `NOT EXISTS (... session_git_branches ...)`
 * for this session. Once any rows exist (which happens on first sync
 * through this helper or via the main accumulator), the SELECT returns
 * nothing and the helper short-circuits.
 *
 * Unlike fork-lineage backfill (which reads only the first 8 KB), this
 * needs the full file because `gitBranch` values can appear on any
 * event. One-time cost per pre-007 session; subsequent syncs no-op.
 */
function backfillGitBranchesIfMissing(opts: {
  db: SqliteAdapter
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const queries = getSyncSessionsQueries(db)
  const needsBackfill = queries.findGitBranchesNeedsBackfill.one({
    session_id: sessionId,
  })
  if (!needsBackfill) return

  const raw = readFullFile(fullPath)
  if (raw === null) return

  const seen = new Map<string, { firstTs: string; lastTs: string }>()
  let lastBranch: string | null = null
  for (const line of raw.split('\n')) {
    if (!line) continue
    let event: Record<string, unknown>
    try {
      event = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    const branch = event.gitBranch
    if (typeof branch !== 'string' || !branch) continue
    const rawTs = event.timestamp
    if (typeof rawTs !== 'string') continue
    lastBranch = branch
    const existing = seen.get(branch)
    if (existing === undefined) {
      seen.set(branch, { firstTs: rawTs, lastTs: rawTs })
    } else {
      if (rawTs < existing.firstTs) existing.firstTs = rawTs
      if (rawTs > existing.lastTs) existing.lastTs = rawTs
    }
  }
  if (seen.size === 0) return

  execWrite(db, () => {
    for (const [branchName, branchTimestamps] of seen) {
      queries.upsertGitBranch.run({
        session_id: sessionId,
        git_branch: branchName,
        first_seen_at: branchTimestamps.firstTs,
        last_seen_at: branchTimestamps.lastTs,
      })
    }
    if (lastBranch !== null) {
      queries.setGitBranchActive.run({
        session_id: sessionId,
        git_branch: lastBranch,
      })
      // Correct `sessions.git_branch` for pre-007 rows that captured the
      // first-sight value instead of the last-sight one. Without this the
      // primary chip in the UI (sourced from sessions.git_branch) would
      // disagree with the `is_last_active` row in the join table.
      queries.updateSessionGitBranchIfDifferent.run({
        session_id: sessionId,
        git_branch: lastBranch,
      })
    }
  })
  logger.debug({ sessionId, branchCount: seen.size }, 'git branches backfilled')
}

/**
 * One-shot backfill for `session_prs` on rows that pre-date migration 008
 * (issue #179). Like the git-branches backfill, this fires from the
 * mtime-skip path. Gated on the `sessions.prs_scanned` sentinel (set to 1
 * exactly once per session, by either the main sync path on a fresh read
 * or by this helper after scanning). Without that sentinel, sessions
 * that legitimately have zero PRs would re-scan every cycle because
 * `NOT EXISTS(session_prs ...)` stays true forever for them.
 *
 * Reads the full file because `pr-link` events can appear anywhere in
 * the stream. Writes to `session_prs` (any PRs found) and to
 * `sessions.prs_scanned = 1`; never touches tokens / tool_calls /
 * token_usage.
 */
function backfillPrsIfMissing(opts: {
  db: SqliteAdapter
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const queries = getSyncSessionsQueries(db)
  const needsBackfill = queries.findPrsNeedsBackfill.one({
    session_id: sessionId,
  })
  if (!needsBackfill) return

  const raw = readFullFile(fullPath)
  if (raw === null) return

  const seen = new Map<
    string,
    { repository: string; number: number; url: string; firstTs: string }
  >()
  for (const line of raw.split('\n')) {
    if (!line.includes('pr-link')) continue
    let event: Record<string, unknown>
    try {
      event = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    if (event.type !== 'pr-link') continue
    const repository = event.prRepository
    const number = event.prNumber
    const url = event.prUrl
    const rawTs = event.timestamp
    if (
      typeof repository !== 'string' ||
      typeof number !== 'number' ||
      typeof url !== 'string' ||
      typeof rawTs !== 'string'
    ) {
      continue
    }
    const key = `${repository}#${number}`
    if (!seen.has(key)) {
      seen.set(key, { repository, number, url, firstTs: rawTs })
    }
  }

  // Always flip the sentinel after a successful read — even when zero PRs
  // were found — so a PR-less session is examined exactly once and never
  // re-scanned. The PR inserts and the sentinel flip share one transaction.
  execWrite(db, () => {
    for (const pr of seen.values()) {
      queries.upsertSessionPr.run({
        session_id: sessionId,
        pr_repository: pr.repository,
        pr_number: pr.number,
        pr_url: pr.url,
        first_seen_at: pr.firstTs,
      })
    }
    queries.markPrsScanned.run({ session_id: sessionId })
  })
  logger.debug({ sessionId, prCount: seen.size }, 'session prs backfilled')
}

/**
 * One-shot backfill for the lifecycle counters (issue #176) on rows that
 * pre-date migration 009. Same shape as `backfillPrsIfMissing`: gated on
 * the `lifecycle_scanned` sentinel, full-file scan because hook events
 * can appear anywhere, writes counters + flips sentinel in one
 * transaction (even when zero matches are found so the backfill
 * self-extinguishes on the first scan).
 *
 * Counts only the three suffixed `SessionStart` subtypes (`:resume`,
 * `:compact`, `:clear`). The bare unsuffixed `SessionStart` fires on
 * every session start and carries no signal.
 */
function backfillLifecycleCountsIfMissing(opts: {
  db: SqliteAdapter
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const queries = getSyncSessionsQueries(db)
  const needsBackfill = queries.findLifecycleNeedsBackfill.one({
    session_id: sessionId,
  })
  if (!needsBackfill) return

  const raw = readFullFile(fullPath)
  if (raw === null) return

  let resumeCount = 0
  let compactCount = 0
  let clearCount = 0
  for (const line of raw.split('\n')) {
    // Cheap prefilter — full JSON.parse only on lines that mention the
    // hook event we care about.
    if (!line.includes('SessionStart')) continue
    let event: Record<string, unknown>
    try {
      event = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    if (event.type !== 'attachment') continue
    const attachment = event.attachment as
      | { hookEvent?: unknown; hookName?: unknown }
      | undefined
    if (attachment?.hookEvent !== 'SessionStart') continue
    const hookName = attachment.hookName
    if (hookName === 'SessionStart:resume') resumeCount++
    else if (hookName === 'SessionStart:compact') compactCount++
    else if (hookName === 'SessionStart:clear') clearCount++
  }

  execWrite(db, () => {
    queries.updateLifecycleCounts.run({
      session_id: sessionId,
      resume_count: resumeCount,
      compact_count: compactCount,
      clear_count: clearCount,
    })
  })
  logger.debug(
    { sessionId, resumeCount, compactCount, clearCount },
    'session lifecycle counts backfilled',
  )
}

/**
 * Scans `~/.claude/projects/*​/*.jsonl` (or `$CC_CLAUDE_PROJECTS`) for new
 * session activity, accumulates per-session and per-day totals, and upserts
 * into `sessions`, `token_usage`, `tool_calls`, and `jsonl_offsets`.
 *
 * Returns a {@link SyncResult} so callers can observe what happened — the
 * background loop in `index.ts` persists this to `system_state.last_sync_result`
 * for the `GET /api/system/sync-status` endpoint.
 *
 * Per-file errors (parse failures, write failures) are collected into the
 * result rather than aborting the whole sync.
 */
export function syncSessions(db: SqliteAdapter, _once = false): SyncResult {
  const queries = getSyncSessionsQueries(db)
  const result: SyncResult = {
    sessionsSynced: 0,
    tokenRecordsSynced: 0,
    toolCallsSynced: 0,
    errorCount: 0,
    errors: [],
  }

  const projectsPath = resolve(config.claudeProjectsDir)

  // listEntriesSync returns [] on missing — matches the old try/catch
  // "no projects dir → return early" contract implicitly.
  const projectEntries = listEntriesSync(projectsPath)

  logger.debug({ fileCount: projectEntries.length }, 'sync-sessions started')

  for (const projEntry of projectEntries) {
    // Skip stray non-directory entries in ~/.claude/projects/ (e.g. .DS_Store,
    // .gitignore). Pre-migration `readdirSync(projPath)` would throw ENOTDIR
    // here and the outer try/catch swallowed it; the facade's listEntriesSync
    // only catches ENOENT, so we have to gate explicitly.
    if (!projEntry.isDirectory) continue
    const projPath = join(projectsPath, projEntry.name)
    const jsonlFiles = listEntriesSync(projPath)
      .filter(
        (jsonlEntry) =>
          !jsonlEntry.isDirectory && jsonlEntry.name.endsWith('.jsonl'),
      )
      .map((jsonlEntry) => jsonlEntry.name)

    for (const file of jsonlFiles) {
      const fullPath = join(projPath, file)
      const sessionId = file.replace('.jsonl', '')

      try {
        // facade.statSync returns null on ENOENT (file removed mid-scan);
        // throws on permission errors which the outer catch handles.
        const fileStat = statSync(fullPath)
        if (!fileStat) continue

        // Check offset record
        const offsetRow = queries.findJsonlOffset.one({ path: fullPath })

        const mtimeChanged =
          !offsetRow || Math.abs(offsetRow.mtime - fileStat.mtimeMs) > 100

        // Issue #175 — one-shot backfill for fork lineage on files synced
        // before migration 006. The mtime gate below correctly skips
        // unchanged files for the main accumulator, but those skipped rows
        // would otherwise keep `forked_from_session_id` NULL forever.
        // Read just line 0 (where `forkedFrom` always lives on a fork) and
        // write the two columns. Self-extinguishing: the SELECT is gated
        // on `forked_from_session_id IS NULL`, so once a row is backfilled
        // (or a real root with no lineage), it never fires again.
        if (!mtimeChanged && offsetRow) {
          backfillForkLineageIfMissing({ db, fullPath, sessionId })
          backfillGitBranchesIfMissing({ db, fullPath, sessionId })
          backfillPrsIfMissing({ db, fullPath, sessionId })
          backfillLifecycleCountsIfMissing({ db, fullPath, sessionId })
          continue
        }

        // Session row — only consulted past this point to detect the narrow
        // placeholder case (issue #154 / #155: a row with neither `ended_at`
        // nor `last_event_ts` populated, about to receive its first events).
        // Queried after the mtime gate so skipped files don't pay the extra
        // SELECT.
        const sessionRow = queries.findSessionGateRow.one({
          session_id: sessionId,
        })

        // Re-read from 0 only for the narrow placeholder case described above.
        // For all other rows the offset is trusted.
        const placeholderNeedsFullRead =
          sessionRow !== null &&
          sessionRow.ended_at === null &&
          sessionRow.last_event_ts === null
        const startOffset =
          placeholderNeedsFullRead || !offsetRow ? 0 : offsetRow.offset

        const fileSize = fileStat.size
        const chunkSize = fileSize - startOffset
        if (chunkSize <= 0) continue

        // readBytesRangeSync returns Uint8Array clamped to bytes actually
        // read — fewer than `chunkSize` if the file shrank between the
        // stat above and this read.
        const buf = readBytesRangeSync(fullPath, startOffset, chunkSize)
        if (buf.length === 0) continue

        const newLines = utf8Decoder.decode(buf).split('\n')

        // Build or update accumulator
        const accumulator =
          startOffset === 0
            ? emptyAccum(sessionId)
            : (() => {
                // Reconstruct from existing session row for incremental updates
                const row = queries.findSessionRow.one({
                  session_id: sessionId,
                })
                if (!row) return emptyAccum(sessionId)
                const restored = emptyAccum(sessionId)
                restored.cwd = row.cwd
                restored.gitBranch = row.git_branch
                restored.model = row.model
                restored.startedAt = row.started_at
                restored.lastEventTs = row.last_event_ts
                restored.resultEndedAt = row.ended_at
                restored.inputTokens = row.input_tokens
                restored.outputTokens = row.output_tokens
                restored.cacheReadTokens = row.cache_read_tokens
                restored.cacheCreateTokens = row.cache_create_tokens
                restored.costUsd = row.cost_usd
                restored.durationMs = row.duration_ms
                restored.errorCount = row.error_count
                restored.rateLimitHit = row.rate_limit_hit
                restored.stopReason = row.stop_reason
                restored.title = row.title
                restored.forkedFromSessionId = row.forked_from_session_id
                restored.forkedFromMessageUuid = row.forked_from_message_uuid
                restored.resumeCount = row.resume_count
                restored.compactCount = row.compact_count
                restored.clearCount = row.clear_count
                return restored
              })()

        const { toolCalls, parseErrorCount } = accumulateLines({
          sessionId,
          lines: newLines,
          accumulator,
        })

        if (parseErrorCount > 0) {
          result.errorCount += parseErrorCount
          result.errors.push({
            file: fullPath,
            message: `${parseErrorCount} malformed JSONL line(s)`,
          })
        }

        const totalTokens =
          accumulator.inputTokens +
          accumulator.outputTokens +
          accumulator.cacheReadTokens +
          accumulator.cacheCreateTokens
        const effectiveTokens =
          accumulator.inputTokens +
          accumulator.outputTokens +
          accumulator.cacheCreateTokens
        const syncedAt = nowIso()

        execWrite(db, () => {
          // Upsert session — `ended_at` is write-forward (only set by real
          // end signals; preservation prevents a later sync with no new
          // result event from clobbering it). `last_event_ts` is always
          // overwritten because MAX-ts is monotonically increasing per
          // sync, so excluded.last_event_ts is always ≥ the stored value.
          queries.upsertSession.run({
            session_id: accumulator.sessionId,
            source: accumulator.source,
            cwd: accumulator.cwd,
            git_branch: accumulator.gitBranch,
            model: accumulator.model,
            started_at: accumulator.startedAt,
            ended_at: accumulator.resultEndedAt,
            last_event_ts: accumulator.lastEventTs,
            input_tokens: accumulator.inputTokens,
            output_tokens: accumulator.outputTokens,
            cache_read_tokens: accumulator.cacheReadTokens,
            cache_create_tokens: accumulator.cacheCreateTokens,
            total_tokens: totalTokens,
            effective_tokens: effectiveTokens,
            cost_usd: accumulator.costUsd,
            duration_ms: accumulator.durationMs,
            error_count: accumulator.errorCount,
            rate_limit_hit: accumulator.rateLimitHit,
            stop_reason: accumulator.stopReason,
            title: accumulator.title,
            forked_from_session_id: accumulator.forkedFromSessionId,
            forked_from_message_uuid: accumulator.forkedFromMessageUuid,
            resume_count: accumulator.resumeCount,
            compact_count: accumulator.compactCount,
            clear_count: accumulator.clearCount,
            synced_at: syncedAt,
          })

          // Upsert daily token_usage (add-only; safe to re-upsert because we accumulate)
          for (const [key, dayTokens] of accumulator.tokensByDay) {
            const [date = '', model = ''] = key.split('|')
            queries.upsertTokenUsage.run({
              date,
              model,
              source: 'ide',
              input_tokens: dayTokens.input,
              output_tokens: dayTokens.output,
              cache_read_tokens: dayTokens.cacheRead,
              cache_create_tokens: dayTokens.cacheCreate,
            })
          }

          // session_git_branches writes (issue #178). Upsert one row per
          // unique gitBranch value seen in this sync batch; merge
          // first/last timestamps with any pre-existing row. After the
          // batch, flip `is_last_active` so exactly the row matching
          // `accumulator.gitBranch` is marked — matches `sessions.git_branch`.
          for (const [
            branchName,
            branchTimestamps,
          ] of accumulator.gitBranchesSeen) {
            queries.upsertGitBranch.run({
              session_id: sessionId,
              git_branch: branchName,
              first_seen_at: branchTimestamps.firstTs,
              last_seen_at: branchTimestamps.lastTs,
            })
          }
          if (accumulator.gitBranch !== null) {
            queries.setGitBranchActive.run({
              session_id: sessionId,
              git_branch: accumulator.gitBranch,
            })
          }

          // session_prs writes (issue #179). One row per unique PR seen;
          // first-seen timestamp is preserved on conflict (DO NOTHING).
          for (const pr of accumulator.prsSeen.values()) {
            queries.upsertSessionPr.run({
              session_id: sessionId,
              pr_repository: pr.repository,
              pr_number: pr.number,
              pr_url: pr.url,
              first_seen_at: pr.firstTs,
            })
          }
          // Mark PRs + lifecycle scanned (issues #179 / #176) when this
          // was a full read — the accumulator saw every line, so the
          // respective backfills never need to touch this file.
          // Incremental reads (startOffset > 0) leave both sentinels
          // alone so the backfills still examine the head, which the
          // tail-only main pass didn't see.
          if (startOffset === 0) {
            queries.markPrsAndLifecycleScanned.run({ session_id: sessionId })
          }

          // tool_calls writes (moved out of accumulateLines so they participate
          // in the same transaction as sessions/token_usage).
          for (const tc of toolCalls) {
            queries.upsertToolCall.run({
              session_id: tc.sessionId,
              tool_use_id: tc.toolUseId,
              tool_name: tc.toolName,
              timestamp: tc.timestamp,
              duration_ms: tc.durationMs,
              error: tc.error,
            })
          }

          // Update offset
          queries.upsertJsonlOffset.run({
            path: fullPath,
            offset: startOffset + buf.length,
            mtime: fileStat.mtimeMs,
            session_id: sessionId,
          })
        })

        result.sessionsSynced++
        result.toolCallsSynced += toolCalls.length
        result.tokenRecordsSynced += accumulator.tokensByDay.size
      } catch (err) {
        const message = errorMessage(err)
        result.errorCount++
        result.errors.push({ file: fullPath, message })
        logger.warn(
          { file: fullPath, error: message },
          'sync-sessions file error',
        )
      }
    }
  }

  logger.info(
    {
      sessions: result.sessionsSynced,
      tokens: result.tokenRecordsSynced,
      toolCalls: result.toolCallsSynced,
      errors: result.errorCount,
    },
    'sync-sessions complete',
  )

  return result
}

// CLI entry: bun run src/lib/sync_sessions.ts --once
if (import.meta.main) {
  const db = getDb()

  await syncSessions(db, true)
  const _count = getSyncSessionsQueries(db).countAllSessions.one({})?.count ?? 0

  process.exit(0)
}
