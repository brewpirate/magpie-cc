import type { Database } from 'bun:sqlite'
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { execWrite, getDb } from '../db'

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
  command: string | null
}

interface ToolCallRecord {
  sessionId: string
  toolUseId: string
  toolName: string
  ts: string
  durationMs: number | null
  error: string | null
  command: string | null
}

interface TurnUsageRecord {
  sessionId: string
  ts: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreateTokens: number
}

interface SessionAccum {
  sessionId: string
  source: string
  cwd: string | null
  gitBranch: string | null
  model: string | null
  startedAt: string | null
  endedAt: string | null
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
    endedAt: null,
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
  turnUsage: TurnUsageRecord[]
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
  const turnUsage: TurnUsageRecord[] = []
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

    // Only use real timestamps for start/end bounds — synthetic fallback timestamps
    // (e.g. last-prompt events that lack a timestamp field) would corrupt ended_at.
    if (rawTs) {
      if (!acc.startedAt || ts < acc.startedAt) acc.startedAt = ts
      if (!acc.endedAt || ts > acc.endedAt) acc.endedAt = ts
    }
    if (event.cwd && !acc.cwd) acc.cwd = event.cwd as string
    if (event.gitBranch && !acc.gitBranch)
      acc.gitBranch = event.gitBranch as string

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

        // Per-turn token cost — links to tool_calls via (session_id, ts).
        turnUsage.push({
          sessionId,
          ts,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheCreateTokens,
        })
      }

      // tool_use blocks inside content — capture command for attribution.
      const content = message.content as
        | Array<Record<string, unknown>>
        | undefined
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_use') {
            const id = block.id as string
            const name = block.name as string
            const input = block.input as Record<string, unknown> | undefined
            const command =
              typeof input?.command === 'string' ? input.command : null
            if (id && name) acc.toolUseMap.set(id, { name, ts, command })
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
                command: stash.command,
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
      if (endedAt) acc.endedAt = endedAt
    } else if (type === 'ai-title') {
      acc.title = (event.title as string) ?? null
    }
  }

  return { toolCalls, turnUsage, parseErrorCount }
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
        const offsetRow = db
          .prepare('SELECT offset, mtime FROM jsonl_offsets WHERE path = ?')
          .get(fullPath) as { offset: number; mtime: number } | null

        // Session row — need re-parse if ended_at IS NULL (active session) or mtime changed
        const sessionRow = db
          .prepare('SELECT ended_at FROM sessions WHERE session_id = ?')
          .get(sessionId) as { ended_at: string | null } | null

        const mtimeChanged =
          !offsetRow || Math.abs(offsetRow.mtime - stat.mtimeMs) > 100
        const sessionOpen = !sessionRow || sessionRow.ended_at === null

        if (!(mtimeChanged || sessionOpen) && offsetRow) continue // nothing new

        // Determine read start position.
        // Re-read from 0 when: no offset exists, file changed without offset, or
        // session is open (ended_at IS NULL) — needed when ended_at was cleared after a bad sync.
        const sessionNeedsEndedAt =
          sessionOpen && sessionRow?.ended_at === null && offsetRow !== null
        const offsetFromRow =
          (mtimeChanged && offsetRow) || (sessionOpen && offsetRow)
            ? offsetRow.offset
            : 0
        const startOffset = sessionNeedsEndedAt ? 0 : offsetFromRow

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
                const row = db
                  .prepare('SELECT * FROM sessions WHERE session_id = ?')
                  .get(sessionId) as Record<string, unknown> | null
                if (!row) return emptyAccum(sessionId)
                const a = emptyAccum(sessionId)
                a.cwd = row.cwd as string | null
                a.gitBranch = row.git_branch as string | null
                a.model = row.model as string | null
                a.startedAt = row.started_at as string | null
                a.endedAt = row.ended_at as string | null
                a.inputTokens = (row.input_tokens as number) ?? 0
                a.outputTokens = (row.output_tokens as number) ?? 0
                a.cacheReadTokens = (row.cache_read_tokens as number) ?? 0
                a.cacheCreateTokens = (row.cache_create_tokens as number) ?? 0
                a.costUsd = row.cost_usd as number | null
                a.durationMs = row.duration_ms as number | null
                a.errorCount = (row.error_count as number) ?? 0
                a.rateLimitHit = (row.rate_limit_hit as number) ?? 0
                a.stopReason = row.stop_reason as string | null
                a.title = row.title as string | null
                return a
              })()

        const { toolCalls, turnUsage, parseErrorCount } = accumulateLines({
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
          // Upsert session — ended_at is only written forward (never cleared once set)
          db.prepare(`
            INSERT INTO sessions (
              session_id, source, cwd, git_branch, model, started_at, ended_at,
              input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
              total_tokens, effective_tokens, cost_usd, duration_ms, error_count,
              rate_limit_hit, stop_reason, title, synced_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(session_id) DO UPDATE SET
              source = excluded.source,
              cwd = excluded.cwd,
              git_branch = excluded.git_branch,
              model = excluded.model,
              started_at = excluded.started_at,
              ended_at = CASE WHEN excluded.ended_at IS NOT NULL THEN excluded.ended_at ELSE sessions.ended_at END,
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
              synced_at = excluded.synced_at
          `).run(
            acc.sessionId,
            acc.source,
            acc.cwd,
            acc.gitBranch,
            acc.model,
            acc.startedAt,
            acc.endedAt,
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

          // tool_calls and turn_usage writes — same transaction as sessions/token_usage.
          for (const tc of toolCalls) {
            db.prepare(`
              INSERT OR REPLACE INTO tool_calls
                (session_id, tool_use_id, tool_name, ts, duration_ms, error, command)
              VALUES (?,?,?,?,?,?,?)
            `).run(
              tc.sessionId,
              tc.toolUseId,
              tc.toolName,
              tc.ts,
              tc.durationMs,
              tc.error,
              tc.command,
            )
          }
          for (const tu of turnUsage) {
            db.prepare(`
              INSERT OR REPLACE INTO turn_usage
                (session_id, ts, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens)
              VALUES (?,?,?,?,?,?)
            `).run(
              tu.sessionId,
              tu.ts,
              tu.inputTokens,
              tu.outputTokens,
              tu.cacheReadTokens,
              tu.cacheCreateTokens,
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
        result.errorCount++
        result.errors.push({
          file: fullPath,
          message: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }

  return result
}

// CLI entry: bun run src/lib/sync_sessions.ts --once
if (import.meta.main) {
  const db = getDb()

  await syncSessions(db, true)
  const _count = (
    db.prepare('SELECT COUNT(*) as n FROM sessions').get() as { n: number }
  ).n

  process.exit(0)
}
