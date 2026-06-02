/**
 * Walks ~/.claude/projects/<dashed-cwd>/<parent-session-id>/subagents/*.jsonl
 * to populate the subagent_sessions table for #10's lanes mode.
 *
 * Subagent JSONLs are quirky:
 *   - Their `sessionId` field equals the PARENT's session_id (collision risk)
 *   - The unique key is `agentId` (filename hex suffix, also a top-level field
 *     on each event)
 *   - `isSidechain: true` distinguishes them from main-thread events
 *   - The sibling `.meta.json` carries `{ agentType, description }`
 *
 * Linkage to a specific Task tool_use in the parent's main JSONL is via
 * timestamp proximity — the parent's Task tool_use timestamp matches the
 * subagent's first-event timestamp within a few ms. We tolerate ±2s for
 * safety (in practice it's <10ms).
 *
 * For parallel Task dispatches, we use stable assignment (sort subagents
 * + candidates by timestamp, claim each tool_use_id once per parent) so
 * two concurrent agents don't both bind to the same parent_tool_use_id.
 */

import { join } from 'node:path'
import {
  computeModelCostUsd,
  createLogger,
  errorMessage,
  nowIso,
} from '@magpie/core'
import { listEntries, readBytes, readFile, stat } from '@magpie/core/fs'
import { z } from 'zod'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'
import { config } from '../config'

/**
 * Single decoder reused per parse for byte-range UTF-8 slicing. Uint8Array
 * has no `.toString('utf8', start, end)` (that's Buffer-specific), so
 * `new TextDecoder().decode(bytes.subarray(start, end))` is the replacement
 * for the per-line decode loop in parseSubagentFile.
 */
const utf8Decoder = new TextDecoder()

const ExistingMtimeRowSchema = z.object({
  agent_id: z.string(),
  file_mtime_ms: z.number(),
})

/**
 * Validates that a parsed JSONL line is a plain object (not an array, null,
 * or scalar). Downstream code reads named fields with their own `typeof`
 * guards, so a permissive shape here is correct — the cast we're replacing
 * was only narrowing `unknown` to "object" without checking.
 */
const JsonObjectSchema = z.record(z.string(), z.unknown())

/**
 * Shape of a parent-session Task/Agent `tool_use` row used for timestamp-
 * proximity binding (see {@link ParentToolUse}). Defined as a schema so the
 * `tool_calls` query in {@link syncSubagents} validates rows at the DB
 * boundary instead of casting unchecked output to the interface type.
 */
const ParentToolUseRowSchema = z.object({
  tool_use_id: z.string(),
  timestamp: z.iso.datetime(),
})

/**
 * Param schema for the `subagent_sessions` row upsert. One named field per
 * column; mirrors the column order in the `INSERT … ON CONFLICT DO UPDATE`
 * SQL inside {@link syncSubagents}. Nullability matches the table DDL.
 * Timestamp fields use `z.iso.datetime()` per #238.
 */
const UpsertSubagentSessionParamsSchema = z.object({
  agent_id: z.string(),
  parent_session_id: z.string(),
  parent_tool_use_id: z.string().nullable(),
  agent_type: z.string().nullable(),
  description: z.string().nullable(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().nullable(),
  event_count: z.number(),
  jsonl_path: z.string(),
  file_mtime_ms: z.number(),
  synced_at: z.iso.datetime(),
})

/** Module logger for the subagent-JSONL sync pass. */
const logger = createLogger('sync-subagents')

/**
 * Subagent first-event must fall within this window of a parent Task tool_use
 * to be considered a candidate match. Observed deltas are <10ms in practice;
 * 2s gives a generous margin for clock skew or buffered writes.
 */
export const SUBAGENT_MATCH_WINDOW_MS = 2000
/** Matches the conventional Claude Code subagent JSONL filename (`agent-<hex>.jsonl`). */
const AGENT_FILENAME_RE = /^agent-[0-9a-f]+\.jsonl$/i

/**
 * Minimal subagent shape needed for parent-tool-use matching. Fields mirror
 * the `subagent_sessions` DB columns so callers can pass DB rows or
 * {@link SubagentRollup} entries through unchanged.
 */
export interface SubagentRecord {
  agent_id: string
  started_at: string | null
}

/**
 * A parent-session Task/Agent `tool_use` that is a candidate for binding to a
 * subagent by timestamp proximity. Shape mirrors the `tool_calls` query result
 * that {@link syncSubagents} fetches from the DB. Type is derived from
 * {@link ParentToolUseRowSchema} — the single source of truth for the shape.
 */
export type ParentToolUse = z.infer<typeof ParentToolUseRowSchema>

/**
 * The result of pairing one subagent with at most one parent `tool_use_id`.
 * `parent_tool_use_id` is null when no candidate falls within
 * {@link SUBAGENT_MATCH_WINDOW_MS} of the subagent's `started_at`.
 */
export interface Assignment {
  agent_id: string
  parent_tool_use_id: string | null
}

/**
 * Fully accumulated subagent record built from one `agent-*.jsonl` file —
 * identity, parent linkage, token/cost rollups, and the source file's path +
 * mtime (used as the incremental-sync watermark). One of these is upserted
 * into `subagent_sessions` per subagent file.
 */
interface SubagentRollup {
  agent_id: string
  parent_session_id: string
  parent_tool_use_id: string | null
  agent_type: string | null
  description: string | null
  cwd: string | null
  model: string | null
  started_at: string | null
  ended_at: string | null
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_create_tokens: number
  total_tokens: number
  effective_tokens: number
  cost_usd: number | null
  duration_ms: number | null
  event_count: number
  jsonl_path: string
  file_mtime_ms: number
}

/**
 * Stable assignment of subagents to parent Task/Agent `tool_use_id`s by
 * timestamp proximity. Pure: no DB, no filesystem, no global state. Each
 * subagent claims at most one tool_use_id; each tool_use_id is claimed by at
 * most one subagent. Inputs are sorted internally — callers do not need to
 * pre-sort, and shuffled inputs produce the same set of assignments.
 *
 * Pairing is sequential-zip (not nearest-neighbor): Claude Code dispatches
 * Task tool_uses sequentially in the parent's event stream, so the Nth Task
 * call spawns the Nth subagent. Order-based zipping is causally correct AND
 * robust against millisecond jitter that would cause nearest-neighbor to
 * cross-bind two parallel dispatches.
 *
 * @param subagents - Subagents to assign, in any order
 * @param parentToolUses - Candidate parent tool_uses (already filtered to the
 *   relevant session and tool names by the caller), in any order
 * @returns One {@link Assignment} per input subagent. Ordered by ascending
 *   `started_at`; subagents with null `started_at` sort last and always
 *   receive a null assignment.
 */
export function assignParentToolUseIds(
  subagents: readonly SubagentRecord[],
  parentToolUses: readonly ParentToolUse[],
): Assignment[] {
  const sortedSubagents = [...subagents].sort((first, second) => {
    const firstTimestamp = first.started_at
      ? Date.parse(first.started_at)
      : Number.POSITIVE_INFINITY
    const secondTimestamp = second.started_at
      ? Date.parse(second.started_at)
      : Number.POSITIVE_INFINITY
    return firstTimestamp - secondTimestamp
  })
  const sortedCandidates = [...parentToolUses].sort(
    (first, second) =>
      Date.parse(first.timestamp) - Date.parse(second.timestamp),
  )
  const candidateTimestamps = sortedCandidates.map((candidate) =>
    Date.parse(candidate.timestamp),
  )

  const assignments: Assignment[] = []
  let candidateIndex = 0
  for (const subagent of sortedSubagents) {
    if (!subagent.started_at) {
      assignments.push({
        agent_id: subagent.agent_id,
        parent_tool_use_id: null,
      })
      continue
    }
    const subagentTimestamp = Date.parse(subagent.started_at)

    // Walk forward through candidates, skipping any whose timestamp is more
    // than the window EARLIER than this subagent (those candidates spawned
    // subagents we don't have parsed events for).
    while (candidateIndex < sortedCandidates.length) {
      const candidateTimestamp = candidateTimestamps[candidateIndex]
      if (
        candidateTimestamp === undefined ||
        candidateTimestamp >= subagentTimestamp - SUBAGENT_MATCH_WINDOW_MS
      ) {
        break
      }
      candidateIndex++
    }

    const currentCandidateTimestamp =
      candidateIndex < sortedCandidates.length
        ? candidateTimestamps[candidateIndex]
        : undefined
    const currentCandidate =
      candidateIndex < sortedCandidates.length
        ? sortedCandidates[candidateIndex]
        : undefined
    if (
      currentCandidate !== undefined &&
      currentCandidateTimestamp !== undefined &&
      Math.abs(currentCandidateTimestamp - subagentTimestamp) <=
        SUBAGENT_MATCH_WINDOW_MS
    ) {
      assignments.push({
        agent_id: subagent.agent_id,
        parent_tool_use_id: currentCandidate.tool_use_id,
      })
      candidateIndex++
    } else {
      assignments.push({
        agent_id: subagent.agent_id,
        parent_tool_use_id: null,
      })
    }
  }
  return assignments
}

/**
 * Parse a single subagent JSONL into a rollup. Returns null if the file
 * is unreadable or the filename doesn't match the conventional shape.
 */
export async function parseSubagentFile(
  jsonlPath: string,
  parentSessionId: string,
  fileMtimeMs: number,
): Promise<SubagentRollup | null> {
  const filename = jsonlPath.split('/').pop() ?? ''
  if (!AGENT_FILENAME_RE.test(filename)) return null
  const agentId = filename.replace(/^agent-/i, '').replace(/\.jsonl$/i, '')
  if (!agentId) return null

  let bytes: Uint8Array
  try {
    bytes = await readBytes(jsonlPath)
  } catch {
    return null
  }

  // Optional sibling .meta.json
  let agentType: string | null = null
  let description: string | null = null
  const metaPath = jsonlPath.replace(/\.jsonl$/i, '.meta.json')
  try {
    const meta = JSON.parse(await readFile(metaPath)) as {
      agentType?: string
      description?: string
    }
    agentType = meta.agentType ?? null
    description = meta.description ?? null
  } catch {
    /* meta is optional */
  }

  let cwd: string | null = null
  let model: string | null = null
  let firstUserText: string | null = null
  let firstTs: string | null = null
  let lastTs: string | null = null
  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheCreateTokens = 0
  let eventCount = 0

  let cursor = 0
  while (cursor < bytes.length) {
    const nl = bytes.indexOf(0x0a, cursor)
    if (nl === -1) break
    const line = utf8Decoder.decode(bytes.subarray(cursor, nl))
    cursor = nl + 1
    if (!line) continue

    let eventObject: Record<string, unknown>
    try {
      eventObject = JsonObjectSchema.parse(JSON.parse(line))
    } catch {
      continue
    }
    eventCount++
    const timestamp =
      typeof eventObject.timestamp === 'string'
        ? eventObject.timestamp
        : undefined
    if (timestamp) {
      if (!firstTs) firstTs = timestamp
      lastTs = timestamp
    }
    if (typeof eventObject.cwd === 'string' && !cwd) cwd = eventObject.cwd

    const message = eventObject.message as Record<string, unknown> | undefined
    if (message) {
      if (typeof message.model === 'string' && !model) model = message.model
      // Capture first user text as a description fallback if .meta.json is missing
      if (
        !description &&
        eventObject.type === 'user' &&
        typeof message.content === 'string'
      ) {
        firstUserText = (message.content as string).slice(0, 200)
      } else if (
        !description &&
        eventObject.type === 'user' &&
        Array.isArray(message.content)
      ) {
        for (const block of message.content as Array<Record<string, unknown>>) {
          if (block.type === 'text' && typeof block.text === 'string') {
            firstUserText ??= block.text.slice(0, 200)
            break
          }
        }
      }
      const usage = message.usage as Record<string, number> | undefined
      if (usage) {
        inputTokens += usage.input_tokens ?? 0
        outputTokens += usage.output_tokens ?? 0
        cacheReadTokens += usage.cache_read_input_tokens ?? 0
        cacheCreateTokens += usage.cache_creation_input_tokens ?? 0
      }
    }
  }

  if (!description && firstUserText) description = firstUserText

  const totalTokens =
    inputTokens + outputTokens + cacheReadTokens + cacheCreateTokens
  // Match `sessions.effective_tokens` convention: input + output + cache_create
  // (cache_read is billed at ~10% in pricing — we surface it separately)
  const effectiveTokens = inputTokens + outputTokens + cacheCreateTokens

  const durationMs =
    firstTs && lastTs
      ? Math.max(0, Date.parse(lastTs) - Date.parse(firstTs))
      : null

  return {
    agent_id: agentId,
    parent_session_id: parentSessionId,
    parent_tool_use_id: null, // filled in later via stable assignment
    agent_type: agentType,
    description,
    cwd,
    model,
    started_at: firstTs,
    ended_at: lastTs,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_read_tokens: cacheReadTokens,
    cache_create_tokens: cacheCreateTokens,
    total_tokens: totalTokens,
    effective_tokens: effectiveTokens,
    cost_usd: computeModelCostUsd({
      model,
      inputTokens,
      outputTokens,
      cacheCreateTokens,
      cacheReadTokens,
    }),
    duration_ms: durationMs,
    event_count: eventCount,
    jsonl_path: jsonlPath,
    file_mtime_ms: fileMtimeMs,
  }
}

/**
 * Walk every project's per-session subagents/ subdir, parse + ingest every
 * agent-*.jsonl found, link to parent tool_use by stable timestamp assignment.
 *
 * Idempotent — safe to run repeatedly. mtime-skip avoids re-parsing files
 * that haven't changed since the last sync (steady-state cost approaches 0).
 */
export async function syncSubagents(
  db: SqliteAdapter,
  // Optional override for tests; production code calls without this arg.
  projectsRoot: string = config.claudeProjectsDir,
): Promise<{
  upserted: number
  skipped_unchanged: number
  skipped_invalid: number
  errors: number
}> {
  let upserted = 0
  let skippedUnchanged = 0
  let skippedInvalid = 0
  let errors = 0

  const findParentToolUses = defineQuery({
    db,
    params: z.object({
      session_id: z.string(),
      window_start: z.iso.datetime(),
      window_end: z.iso.datetime(),
    }),
    result: ParentToolUseRowSchema,
    sql: `SELECT tool_use_id, timestamp FROM tool_calls
          WHERE session_id = $session_id AND tool_name IN ('Agent','Task')
            AND timestamp BETWEEN $window_start AND $window_end
          ORDER BY timestamp ASC`,
  })

  const findExistingMtimes = defineQuery({
    db,
    params: z.object({}),
    result: ExistingMtimeRowSchema,
    sql: 'SELECT agent_id, file_mtime_ms FROM subagent_sessions',
  })

  const upsertSubagentSession = defineWrite({
    db,
    params: UpsertSubagentSessionParamsSchema,
    sql: `
      INSERT INTO subagent_sessions (
        agent_id, parent_session_id, parent_tool_use_id,
        agent_type, description, cwd, model,
        started_at, ended_at,
        input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
        total_tokens, effective_tokens, cost_usd,
        duration_ms, event_count,
        jsonl_path, file_mtime_ms, synced_at
      )
      VALUES (
        $agent_id, $parent_session_id, $parent_tool_use_id,
        $agent_type, $description, $cwd, $model,
        $started_at, $ended_at,
        $input_tokens, $output_tokens, $cache_read_tokens, $cache_create_tokens,
        $total_tokens, $effective_tokens, $cost_usd,
        $duration_ms, $event_count,
        $jsonl_path, $file_mtime_ms, $synced_at
      )
      ON CONFLICT(agent_id) DO UPDATE SET
        parent_session_id = excluded.parent_session_id,
        parent_tool_use_id = excluded.parent_tool_use_id,
        agent_type = excluded.agent_type,
        description = excluded.description,
        cwd = excluded.cwd,
        model = excluded.model,
        started_at = excluded.started_at,
        ended_at = excluded.ended_at,
        input_tokens = excluded.input_tokens,
        output_tokens = excluded.output_tokens,
        cache_read_tokens = excluded.cache_read_tokens,
        cache_create_tokens = excluded.cache_create_tokens,
        total_tokens = excluded.total_tokens,
        effective_tokens = excluded.effective_tokens,
        cost_usd = excluded.cost_usd,
        duration_ms = excluded.duration_ms,
        event_count = excluded.event_count,
        jsonl_path = excluded.jsonl_path,
        file_mtime_ms = excluded.file_mtime_ms,
        synced_at = excluded.synced_at
    `,
  })

  // listEntries returns [] for a missing dir, matching the old readdirSync
  // try/catch contract — the early-return-when-missing branch is implicit.
  const projectDirs = await listEntries(projectsRoot)

  // Existing rows' mtimes — used to skip files that haven't changed
  const existingMtimes = new Map<string, number>()
  for (const row of findExistingMtimes.all({})) {
    existingMtimes.set(row.agent_id, row.file_mtime_ms)
  }

  // Pre-collect: parentSessionId → list of (file, mtime) we need to (re)parse
  const toParseByParent = new Map<
    string,
    Array<{ filepath: string; mtime_ms: number; agent_id: string }>
  >()

  for (const projDir of projectDirs) {
    const projPath = join(projectsRoot, projDir.name)
    const projEntries = await listEntries(projPath)

    for (const entry of projEntries) {
      const sessionDir = join(projPath, entry.name)
      // Stat with link-following — the pre-migration code used statSync which
      // follows symlinks; listEntries' isDirectory is link-itself-only and
      // would skip a symlinked session dir.
      const sessStat = await stat(sessionDir)
      if (!sessStat?.isDirectory) continue
      const subagentsDir = join(sessionDir, 'subagents')
      const sub = await listEntries(subagentsDir)
      if (sub.length === 0) continue

      const parentSessionId = entry.name

      for (const agentEntry of sub) {
        const agentFile = agentEntry.name
        // Silent skip for non-jsonl siblings (.meta.json, etc.) — these aren't
        // attempts at being subagent files, just data Claude Code writes alongside.
        if (!agentFile.endsWith('.jsonl')) continue
        if (!AGENT_FILENAME_RE.test(agentFile)) {
          skippedInvalid++
          continue
        }
        const fullPath = join(subagentsDir, agentFile)
        const agentId = agentFile
          .replace(/^agent-/i, '')
          .replace(/\.jsonl$/i, '')

        const fileStat = await stat(fullPath)
        if (!fileStat) {
          errors++
          continue
        }
        const mtimeMs = fileStat.mtimeMs

        // mtime-skip: if the row already reflects this mtime, don't reparse
        const known = existingMtimes.get(agentId)
        if (known !== undefined && known === mtimeMs) {
          skippedUnchanged++
          continue
        }

        const list = toParseByParent.get(parentSessionId) ?? []
        list.push({ filepath: fullPath, mtime_ms: mtimeMs, agent_id: agentId })
        toParseByParent.set(parentSessionId, list)
      }
    }
  }

  // Parse + assign + write per parent so the stable parent_tool_use_id
  // assignment sees ALL subagents in the same parent at once. Whole batch in
  // a single execWrite so SQLite groups the writes under one BEGIN IMMEDIATE.
  // Single timestamp for the whole batch so every row written under this
  // run shares the same `synced_at` — preserves the original semantics.
  const batchSyncedAt = nowIso()

  // Build batch: for each parent, parse all dirty files then assign in one go
  const batch: Array<{
    rollup: SubagentRollup
    sortedKey: number
  }> = []

  for (const [parentSessionId, files] of toParseByParent) {
    const rollups: SubagentRollup[] = []
    for (const file of files) {
      const rollup = await parseSubagentFile(
        file.filepath,
        parentSessionId,
        file.mtime_ms,
      )
      if (!rollup) {
        skippedInvalid++
        continue
      }
      rollups.push(rollup)
    }

    // Sort by started_at ASC for stable assignment — newer/null-ts subagents go last.
    rollups.sort((first, second) => {
      const firstTimestamp = first.started_at
        ? Date.parse(first.started_at)
        : Number.POSITIVE_INFINITY
      const secondTimestamp = second.started_at
        ? Date.parse(second.started_at)
        : Number.POSITIVE_INFINITY
      return firstTimestamp - secondTimestamp
    })

    // Compute the window across all rollups so the SQL prefilters candidate
    // tool_uses to those that could plausibly match. tool_name is "Agent" in
    // emitted Claude Code blocks; "Task" is included defensively in case the
    // naming ever flips.
    const subagentTimes = rollups
      .map((rollup) =>
        rollup.started_at ? Date.parse(rollup.started_at) : null,
      )
      .filter((subagentTime): subagentTime is number => subagentTime != null)

    let parentToolUses: ParentToolUse[] = []
    if (subagentTimes.length > 0) {
      const earliest = Math.min(...subagentTimes)
      const latest = Math.max(...subagentTimes)
      const windowStart = new Date(
        earliest - SUBAGENT_MATCH_WINDOW_MS,
      ).toISOString()
      const windowEnd = new Date(
        latest + SUBAGENT_MATCH_WINDOW_MS,
      ).toISOString()
      parentToolUses = findParentToolUses.all({
        session_id: parentSessionId,
        window_start: windowStart,
        window_end: windowEnd,
      })
    }

    const assignments = assignParentToolUseIds(
      rollups.map((rollup) => ({
        agent_id: rollup.agent_id,
        started_at: rollup.started_at,
      })),
      parentToolUses,
    )
    const linkByAgent = new Map(
      assignments.map((assignment) => [
        assignment.agent_id,
        assignment.parent_tool_use_id,
      ]),
    )
    for (const rollup of rollups) {
      rollup.parent_tool_use_id = linkByAgent.get(rollup.agent_id) ?? null
      batch.push({
        rollup,
        sortedKey: rollup.started_at ? Date.parse(rollup.started_at) : 0,
      })
    }
  }

  if (batch.length === 0) {
    return {
      upserted,
      skipped_unchanged: skippedUnchanged,
      skipped_invalid: skippedInvalid,
      errors,
    }
  }

  // Single transaction for the whole batch — eliminates per-row execWrite cost.
  execWrite(db, () => {
    for (const item of batch) {
      const rollup = item.rollup
      try {
        upsertSubagentSession.run({
          agent_id: rollup.agent_id,
          parent_session_id: rollup.parent_session_id,
          parent_tool_use_id: rollup.parent_tool_use_id,
          agent_type: rollup.agent_type,
          description: rollup.description,
          cwd: rollup.cwd,
          model: rollup.model,
          started_at: rollup.started_at,
          ended_at: rollup.ended_at,
          input_tokens: rollup.input_tokens,
          output_tokens: rollup.output_tokens,
          cache_read_tokens: rollup.cache_read_tokens,
          cache_create_tokens: rollup.cache_create_tokens,
          total_tokens: rollup.total_tokens,
          effective_tokens: rollup.effective_tokens,
          cost_usd: rollup.cost_usd,
          duration_ms: rollup.duration_ms,
          event_count: rollup.event_count,
          jsonl_path: rollup.jsonl_path,
          file_mtime_ms: rollup.file_mtime_ms,
          synced_at: batchSyncedAt,
        })
        upserted++
      } catch (err) {
        errors++
        logger.warn(
          {
            agentId: rollup.agent_id,
            error: errorMessage(err),
          },
          'sync-subagents upsert failed',
        )
      }
    }
  })

  logger.info(
    { upserted, skipped: skippedUnchanged, errors },
    'sync-subagents complete',
  )

  return {
    upserted,
    skipped_unchanged: skippedUnchanged,
    skipped_invalid: skippedInvalid,
    errors,
  }
}
