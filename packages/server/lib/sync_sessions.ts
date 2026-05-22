import type { Database } from 'bun:sqlite'
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createLogger, ForkedFromSchema, SessionRowSchema } from '@helios/core'
import { z } from 'zod'
import { execWrite } from 'zqlite'
import { getDb } from '../db'
import { CountRowSchema } from './queries/common'

const OffsetRowSchema = z.object({
  offset: z.number().int(),
  mtime: z.number(),
})

const SessionGateRowSchema = z.object({
  ended_at: z.string().nullable(),
  last_event_ts: z.string().nullable(),
})

const logger = createLogger('sync-sessions')

const TEN_MINUTES_MS = 10 * 60 * 1000
const DEFAULT_PROJECTS_PATH = join(homedir(), '.claude', 'projects')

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

interface ToolUseStash {
  name: string
  ts: string
}

interface ToolCallRecord {
  sessionId: string
  toolUseId: string
  toolName: string
  ts: string
  durationMs: number | null
  error: string | null
}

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
   * `acc.gitBranch` (singular) remains the **last** value seen — drives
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

function localDateOf(iso: string): string {
  // Extract YYYY-MM-DD in local time from an ISO 8601 string
  return new Date(iso).toLocaleDateString('en-CA') // "YYYY-MM-DD"
}

interface AccumulateLinesOpts {
  sessionId: string
  lines: string[]
  acc: SessionAccum
}

interface AccumulateLinesResult {
  toolCalls: ToolCallRecord[]
  parseErrorCount: number
}

/**
 * Pure accumulator step: walks JSONL event lines, mutates `acc` with rolled-up
 * session/token state, and returns any tool_call records discovered (caller
 * persists them) plus a count of malformed lines that were skipped. Has no DB
 * dependency so it can be unit-tested with a plain string array.
 */
export function accumulateLines(
  opts: AccumulateLinesOpts,
): AccumulateLinesResult {
  const { sessionId, lines, acc } = opts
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
    const ts = rawTs ?? new Date().toISOString()

    // Only use real timestamps for start/last-event bounds — synthetic fallback
    // timestamps (e.g. last-prompt events that lack a timestamp field) would
    // corrupt these values.
    if (rawTs) {
      if (!acc.startedAt || ts < acc.startedAt) acc.startedAt = ts
      if (!acc.lastEventTs || ts > acc.lastEventTs) acc.lastEventTs = ts
    }
    if (event.cwd && !acc.cwd) acc.cwd = event.cwd as string
    // Multi-branch tracking (issue #178). `acc.gitBranch` switches from
    // first-sight to last-sight semantics so it ends up as whichever
    // branch the user's terminal showed at session end — drives the
    // existing single `sessions.git_branch` column. The `gitBranchesSeen`
    // map records first/last timestamps for every unique value so the
    // sync can emit one row per branch into `session_git_branches`.
    if (event.gitBranch) {
      const branchName = event.gitBranch as string
      acc.gitBranch = branchName
      const existing = acc.gitBranchesSeen.get(branchName)
      if (existing === undefined) {
        acc.gitBranchesSeen.set(branchName, { firstTs: ts, lastTs: ts })
      } else {
        if (ts < existing.firstTs) existing.firstTs = ts
        if (ts > existing.lastTs) existing.lastTs = ts
      }
    }

    // Fork provenance (issue #175). `forkedFrom` is present on every line
    // copied from the root session at branch time; new-to-branch lines omit
    // it. Capture once; tolerate malformed values silently — the field is
    // metadata, not load-bearing for the rest of the accumulator.
    if (acc.forkedFromSessionId === null && event.forkedFrom != null) {
      const parsed = ForkedFromSchema.safeParse(event.forkedFrom)
      if (parsed.success) {
        acc.forkedFromSessionId = parsed.data.sessionId
        acc.forkedFromMessageUuid = parsed.data.messageUuid
      }
    }

    if (type === 'assistant') {
      const message = event.message as Record<string, unknown> | undefined
      if (!message) continue

      if (message.model && !acc.model) acc.model = message.model as string

      const usage = message.usage as Record<string, number> | undefined
      if (usage) {
        const inputTokens = Number(usage.input_tokens ?? 0)
        const outputTokens = Number(usage.output_tokens ?? 0)
        const cacheReadTokens = Number(usage.cache_read_input_tokens ?? 0)
        const cacheCreateTokens = Number(usage.cache_creation_input_tokens ?? 0)
        acc.inputTokens += inputTokens
        acc.outputTokens += outputTokens
        acc.cacheReadTokens += cacheReadTokens
        acc.cacheCreateTokens += cacheCreateTokens

        const day = localDateOf(ts)
        const model = (message.model as string) ?? acc.model ?? 'unknown'
        const key = `${day}|${model}`
        const existing = acc.tokensByDay.get(key) ?? {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheCreate: 0,
        }
        existing.input += inputTokens
        existing.output += outputTokens
        existing.cacheRead += cacheReadTokens
        existing.cacheCreate += cacheCreateTokens
        acc.tokensByDay.set(key, existing)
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
            if (id && name) acc.toolUseMap.set(id, { name, ts })
          }
        }
      }

      // check for rate limit in stop_reason or stop_details
      const stopReason = message.stop_reason as string | undefined
      if (stopReason === 'rate_limit') acc.rateLimitHit = 1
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
            const stash = acc.toolUseMap.get(toolUseId)
            if (stash) {
              const startTs = new Date(stash.ts).getTime()
              const endTs = new Date(ts).getTime()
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
                ts: stash.ts,
                durationMs,
                error: errorContent,
              })

              if (isError !== 0) acc.errorCount++
              acc.toolUseMap.delete(toolUseId) // matched
            }
          }
        }
      }
    } else if (type === 'result') {
      // claude -p session-end event
      acc.costUsd = Number(event.total_cost_usd ?? NaN) || null
      acc.durationMs = Number(event.duration_ms ?? NaN) || null
      acc.stopReason = (event.stop_reason as string) ?? null
      if (event.is_error === true) acc.errorCount++
      const endedAt = event.ended_at as string | undefined
      if (endedAt) acc.resultEndedAt = endedAt
    } else if (type === 'ai-title') {
      acc.title = (event.title as string) ?? null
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
        if (!acc.prsSeen.has(key)) {
          acc.prsSeen.set(key, { repository, number, url, firstTs: ts })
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
        if (hookName === 'SessionStart:resume') acc.resumeCount++
        else if (hookName === 'SessionStart:compact') acc.compactCount++
        else if (hookName === 'SessionStart:clear') acc.clearCount++
      }
    }
  }

  return { toolCalls, parseErrorCount }
}

// First 8 KB is more than enough to span line 0 in every Claude JSONL we've
// inspected — the first hook-event line is typically a few KB; reading
// further wastes IO. If line 0 ever grows beyond this we'll see it in the
// log message below and bump the constant.
const FORK_BACKFILL_HEAD_BYTES = 8 * 1024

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
  db: Database
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const needsBackfill = db
    .prepare(
      'SELECT 1 AS x FROM sessions WHERE session_id = ? AND forked_from_session_id IS NULL',
    )
    .get(sessionId)
  if (!needsBackfill) return

  let fd: number
  try {
    fd = openSync(fullPath, 'r')
  } catch {
    return
  }
  const buf = Buffer.allocUnsafe(FORK_BACKFILL_HEAD_BYTES)
  let bytesRead = 0
  try {
    bytesRead = readSync(fd, buf, 0, FORK_BACKFILL_HEAD_BYTES, 0)
  } catch {
    return
  } finally {
    closeSync(fd)
  }
  if (bytesRead === 0) return

  const firstNewline = buf.indexOf(0x0a, 0)
  const end =
    firstNewline === -1 ? bytesRead : Math.min(firstNewline, bytesRead)
  const line = buf.subarray(0, end).toString('utf8').trim()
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
    db.prepare(
      `UPDATE sessions
       SET forked_from_session_id = ?,
           forked_from_message_uuid = ?
       WHERE session_id = ?
         AND forked_from_session_id IS NULL`,
    ).run(parsed.data.sessionId, parsed.data.messageUuid, sessionId)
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
  db: Database
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const needsBackfill = db
    .prepare(
      `SELECT 1 AS x FROM sessions s
       WHERE s.session_id = ?
         AND s.git_branch IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM session_git_branches b WHERE b.session_id = s.session_id
         )`,
    )
    .get(sessionId)
  if (!needsBackfill) return

  let raw: string
  try {
    const fd = openSync(fullPath, 'r')
    try {
      const stat = statSync(fullPath)
      const buf = Buffer.allocUnsafe(stat.size)
      const bytes = readSync(fd, buf, 0, stat.size, 0)
      raw = buf.subarray(0, bytes).toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return
  }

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
    for (const [branchName, ts] of seen) {
      db.prepare(`
        INSERT INTO session_git_branches
          (session_id, git_branch, first_seen_at, last_seen_at, is_last_active)
        VALUES (?, ?, ?, ?, 0)
        ON CONFLICT(session_id, git_branch) DO UPDATE SET
          first_seen_at = MIN(first_seen_at, excluded.first_seen_at),
          last_seen_at  = MAX(last_seen_at,  excluded.last_seen_at)
      `).run(sessionId, branchName, ts.firstTs, ts.lastTs)
    }
    if (lastBranch !== null) {
      db.prepare(
        'UPDATE session_git_branches SET is_last_active = CASE WHEN git_branch = ? THEN 1 ELSE 0 END WHERE session_id = ?',
      ).run(lastBranch, sessionId)
      // Correct `sessions.git_branch` for pre-007 rows that captured the
      // first-sight value instead of the last-sight one. Without this the
      // primary chip in the UI (sourced from sessions.git_branch) would
      // disagree with the `is_last_active` row in the join table.
      db.prepare(
        'UPDATE sessions SET git_branch = ? WHERE session_id = ? AND git_branch IS NOT NULL AND git_branch != ?',
      ).run(lastBranch, sessionId, lastBranch)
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
  db: Database
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const needsBackfill = db
    .prepare(
      'SELECT 1 AS x FROM sessions WHERE session_id = ? AND prs_scanned = 0',
    )
    .get(sessionId)
  if (!needsBackfill) return

  let raw: string
  try {
    const fd = openSync(fullPath, 'r')
    try {
      const stat = statSync(fullPath)
      const buf = Buffer.allocUnsafe(stat.size)
      const bytes = readSync(fd, buf, 0, stat.size, 0)
      raw = buf.subarray(0, bytes).toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return
  }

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
      db.prepare(`
        INSERT INTO session_prs
          (session_id, pr_repository, pr_number, pr_url, first_seen_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(session_id, pr_repository, pr_number) DO NOTHING
      `).run(sessionId, pr.repository, pr.number, pr.url, pr.firstTs)
    }
    db.prepare('UPDATE sessions SET prs_scanned = 1 WHERE session_id = ?').run(
      sessionId,
    )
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
  db: Database
  fullPath: string
  sessionId: string
}): void {
  const { db, fullPath, sessionId } = opts
  const needsBackfill = db
    .prepare(
      'SELECT 1 AS x FROM sessions WHERE session_id = ? AND lifecycle_scanned = 0',
    )
    .get(sessionId)
  if (!needsBackfill) return

  let raw: string
  try {
    const fd = openSync(fullPath, 'r')
    try {
      const stat = statSync(fullPath)
      const buf = Buffer.allocUnsafe(stat.size)
      const bytes = readSync(fd, buf, 0, stat.size, 0)
      raw = buf.subarray(0, bytes).toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return
  }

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
    db.prepare(
      `UPDATE sessions
       SET resume_count = ?,
           compact_count = ?,
           clear_count = ?,
           lifecycle_scanned = 1
       WHERE session_id = ?`,
    ).run(resumeCount, compactCount, clearCount, sessionId)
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
export async function syncSessions(
  db: Database,
  _once = false,
): Promise<SyncResult> {
  const result: SyncResult = {
    sessionsSynced: 0,
    tokenRecordsSynced: 0,
    toolCallsSynced: 0,
    errorCount: 0,
    errors: [],
  }

  const projectsPath = resolve(
    (process.env.CC_CLAUDE_PROJECTS ?? DEFAULT_PROJECTS_PATH).replace(
      '~',
      homedir(),
    ),
  )

  let projectDirs: string[]
  try {
    projectDirs = readdirSync(projectsPath)
  } catch {
    return result // ~/.claude/projects not found — nothing to sync
  }

  logger.debug({ fileCount: projectDirs.length }, 'sync-sessions started')

  for (const projDir of projectDirs) {
    const projPath = join(projectsPath, projDir)
    let jsonlFiles: string[]
    try {
      jsonlFiles = readdirSync(projPath).filter((f) => f.endsWith('.jsonl'))
    } catch {
      continue
    }

    for (const file of jsonlFiles) {
      const fullPath = join(projPath, file)
      const sessionId = file.replace('.jsonl', '')

      try {
        let stat: ReturnType<typeof statSync>
        try {
          stat = statSync(fullPath)
        } catch {
          continue
        }

        // Check offset record
        const offsetRaw = db
          .prepare('SELECT offset, mtime FROM jsonl_offsets WHERE path = ?')
          .get(fullPath)
        const offsetRow = offsetRaw ? OffsetRowSchema.parse(offsetRaw) : null

        const mtimeChanged =
          !offsetRow || Math.abs(offsetRow.mtime - stat.mtimeMs) > 100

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
        const sessionRaw = db
          .prepare(
            'SELECT ended_at, last_event_ts FROM sessions WHERE session_id = ?',
          )
          .get(sessionId)
        const sessionRow = sessionRaw
          ? SessionGateRowSchema.parse(sessionRaw)
          : null

        // Re-read from 0 only for the narrow placeholder case described above.
        // For all other rows the offset is trusted.
        const placeholderNeedsFullRead =
          sessionRow !== null &&
          sessionRow.ended_at === null &&
          sessionRow.last_event_ts === null
        const startOffset =
          placeholderNeedsFullRead || !offsetRow ? 0 : offsetRow.offset

        const fd = openSync(fullPath, 'r')
        const fileSize = stat.size
        const chunkSize = fileSize - startOffset

        if (chunkSize <= 0) {
          closeSync(fd)
          continue
        }

        const buf = Buffer.allocUnsafe(chunkSize)
        let bytesRead = 0
        try {
          bytesRead = readSync(fd, buf, 0, chunkSize, startOffset)
        } finally {
          closeSync(fd)
        }

        if (bytesRead === 0) continue

        const newLines = buf.subarray(0, bytesRead).toString('utf8').split('\n')

        // Build or update accumulator
        const acc =
          startOffset === 0
            ? emptyAccum(sessionId)
            : (() => {
                // Reconstruct from existing session row for incremental updates
                const raw = db
                  .prepare('SELECT * FROM sessions WHERE session_id = ?')
                  .get(sessionId)
                if (!raw) return emptyAccum(sessionId)
                const row = SessionRowSchema.parse(raw)
                const a = emptyAccum(sessionId)
                a.cwd = row.cwd
                a.gitBranch = row.git_branch
                a.model = row.model
                a.startedAt = row.started_at
                a.lastEventTs = row.last_event_ts
                a.resultEndedAt = row.ended_at
                a.inputTokens = row.input_tokens
                a.outputTokens = row.output_tokens
                a.cacheReadTokens = row.cache_read_tokens
                a.cacheCreateTokens = row.cache_create_tokens
                a.costUsd = row.cost_usd
                a.durationMs = row.duration_ms
                a.errorCount = row.error_count
                a.rateLimitHit = row.rate_limit_hit
                a.stopReason = row.stop_reason
                a.title = row.title
                a.forkedFromSessionId = row.forked_from_session_id
                a.forkedFromMessageUuid = row.forked_from_message_uuid
                a.resumeCount = row.resume_count
                a.compactCount = row.compact_count
                a.clearCount = row.clear_count
                return a
              })()

        const { toolCalls, parseErrorCount } = accumulateLines({
          sessionId,
          lines: newLines,
          acc,
        })

        if (parseErrorCount > 0) {
          result.errorCount += parseErrorCount
          result.errors.push({
            file: fullPath,
            message: `${parseErrorCount} malformed JSONL line(s)`,
          })
        }

        const totalTokens =
          acc.inputTokens +
          acc.outputTokens +
          acc.cacheReadTokens +
          acc.cacheCreateTokens
        const effectiveTokens =
          acc.inputTokens + acc.outputTokens + acc.cacheCreateTokens
        const syncedAt = new Date().toISOString()

        execWrite(db, () => {
          // Upsert session — `ended_at` is write-forward (only set by real
          // end signals; preservation prevents a later sync with no new
          // result event from clobbering it). `last_event_ts` is always
          // overwritten because MAX-ts is monotonically increasing per
          // sync, so excluded.last_event_ts is always ≥ the stored value.
          db.prepare(`
            INSERT INTO sessions (
              session_id, source, cwd, git_branch, model, started_at, ended_at, last_event_ts,
              input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
              total_tokens, effective_tokens, cost_usd, duration_ms, error_count,
              rate_limit_hit, stop_reason, title,
              forked_from_session_id, forked_from_message_uuid,
              resume_count, compact_count, clear_count,
              synced_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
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
              synced_at = excluded.synced_at
          `).run(
            acc.sessionId,
            acc.source,
            acc.cwd,
            acc.gitBranch,
            acc.model,
            acc.startedAt,
            acc.resultEndedAt,
            acc.lastEventTs,
            acc.inputTokens,
            acc.outputTokens,
            acc.cacheReadTokens,
            acc.cacheCreateTokens,
            totalTokens,
            effectiveTokens,
            acc.costUsd,
            acc.durationMs,
            acc.errorCount,
            acc.rateLimitHit,
            acc.stopReason,
            acc.title,
            acc.forkedFromSessionId,
            acc.forkedFromMessageUuid,
            acc.resumeCount,
            acc.compactCount,
            acc.clearCount,
            syncedAt,
          )

          // Upsert daily token_usage (add-only; safe to re-upsert because we accumulate)
          for (const [key, val] of acc.tokensByDay) {
            const [date = '', model = ''] = key.split('|')
            db.prepare(`
              INSERT INTO token_usage (date, model, source, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens)
              VALUES (?,?,?,?,?,?,?)
              ON CONFLICT(date, model, source) DO UPDATE SET
                input_tokens = input_tokens + excluded.input_tokens,
                output_tokens = output_tokens + excluded.output_tokens,
                cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens,
                cache_create_tokens = cache_create_tokens + excluded.cache_create_tokens
            `).run(
              date,
              model,
              'ide',
              val.input,
              val.output,
              val.cacheRead,
              val.cacheCreate,
            )
          }

          // session_git_branches writes (issue #178). Upsert one row per
          // unique gitBranch value seen in this sync batch; merge
          // first/last timestamps with any pre-existing row. After the
          // batch, flip `is_last_active` so exactly the row matching
          // `acc.gitBranch` is marked — matches `sessions.git_branch`.
          for (const [branchName, ts] of acc.gitBranchesSeen) {
            db.prepare(`
              INSERT INTO session_git_branches
                (session_id, git_branch, first_seen_at, last_seen_at, is_last_active)
              VALUES (?, ?, ?, ?, 0)
              ON CONFLICT(session_id, git_branch) DO UPDATE SET
                first_seen_at = MIN(first_seen_at, excluded.first_seen_at),
                last_seen_at  = MAX(last_seen_at,  excluded.last_seen_at)
            `).run(sessionId, branchName, ts.firstTs, ts.lastTs)
          }
          if (acc.gitBranch !== null) {
            db.prepare(
              'UPDATE session_git_branches SET is_last_active = CASE WHEN git_branch = ? THEN 1 ELSE 0 END WHERE session_id = ?',
            ).run(acc.gitBranch, sessionId)
          }

          // session_prs writes (issue #179). One row per unique PR seen;
          // first-seen timestamp is preserved on conflict (DO NOTHING).
          for (const pr of acc.prsSeen.values()) {
            db.prepare(`
              INSERT INTO session_prs
                (session_id, pr_repository, pr_number, pr_url, first_seen_at)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(session_id, pr_repository, pr_number) DO NOTHING
            `).run(sessionId, pr.repository, pr.number, pr.url, pr.firstTs)
          }
          // Mark PRs + lifecycle scanned (issues #179 / #176) when this
          // was a full read — the accumulator saw every line, so the
          // respective backfills never need to touch this file.
          // Incremental reads (startOffset > 0) leave both sentinels
          // alone so the backfills still examine the head, which the
          // tail-only main pass didn't see.
          if (startOffset === 0) {
            db.prepare(
              'UPDATE sessions SET prs_scanned = 1, lifecycle_scanned = 1 WHERE session_id = ?',
            ).run(sessionId)
          }

          // tool_calls writes (moved out of accumulateLines so they participate
          // in the same transaction as sessions/token_usage).
          for (const tc of toolCalls) {
            db.prepare(`
              INSERT OR REPLACE INTO tool_calls
                (session_id, tool_use_id, tool_name, ts, duration_ms, error)
              VALUES (?,?,?,?,?,?)
            `).run(
              tc.sessionId,
              tc.toolUseId,
              tc.toolName,
              tc.ts,
              tc.durationMs,
              tc.error,
            )
          }

          // Update offset
          db.prepare(`
            INSERT OR REPLACE INTO jsonl_offsets (path, offset, mtime, session_id)
            VALUES (?,?,?,?)
          `).run(fullPath, startOffset + bytesRead, stat.mtimeMs, sessionId)
        })

        result.sessionsSynced++
        result.toolCallsSynced += toolCalls.length
        result.tokenRecordsSynced += acc.tokensByDay.size
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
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
  const _count = CountRowSchema.parse(
    db.prepare('SELECT COUNT(*) as n FROM sessions').get(),
  ).n

  process.exit(0)
}
