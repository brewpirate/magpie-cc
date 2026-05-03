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

import type { Database } from 'bun:sqlite'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DEFAULT_PROJECTS_ROOT = join(homedir(), '.claude', 'projects')
// Subagent first-event must fall within this window of a parent Task tool_use
// to be considered a candidate match. Observed deltas are <10ms in practice;
// 2s gives a generous margin for clock skew or buffered writes.
const PARENT_LINK_TOLERANCE_MS = 2_000
// Validate the conventional Claude Code subagent filename shape.
const AGENT_FILENAME_RE = /^agent-[0-9a-f]+\.jsonl$/i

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
 * Stable assignment of subagents → parent Task tool_use_ids by nearest unclaimed
 * timestamp. Caller passes pre-sorted subagents (by started_at ASC). Returns a
 * Map<agent_id, tool_use_id | null> so each tool_use_id is claimed at most once
 * per parent_session_id.
 */
function assignParentToolUseIds(
  db: Database,
  parentSessionId: string,
  subagents: Array<{ agent_id: string; started_at: string | null }>,
): Map<string, string | null> {
  const out = new Map<string, string | null>()
  if (subagents.length === 0) return out

  // Pull all candidate Task tool_uses in this parent session within the broadest
  // possible window covering all subagents — single query, single sort.
  const earliest = subagents
    .map((s) => (s.started_at ? Date.parse(s.started_at) : null))
    .filter((v): v is number => v != null)
    .reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY)
  const latest = subagents
    .map((s) => (s.started_at ? Date.parse(s.started_at) : null))
    .filter((v): v is number => v != null)
    .reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY)

  if (!Number.isFinite(earliest)) {
    for (const s of subagents) out.set(s.agent_id, null)
    return out
  }

  const windowStart = new Date(
    earliest - PARENT_LINK_TOLERANCE_MS,
  ).toISOString()
  const windowEnd = new Date(latest + PARENT_LINK_TOLERANCE_MS).toISOString()
  // tool_name is "Agent" in the actual JSONL block (verified empirically).
  // Including 'Task' too in case Claude Code ever changes naming. Reviewer
  // suggested dropping 'Agent' as dead code — but it's the live name in
  // Claude Code's emitted tool_use blocks; 'Task' would be the dead one.
  const candidates = db
    .prepare(
      `SELECT tool_use_id, ts FROM tool_calls
       WHERE session_id = ? AND tool_name IN ('Agent','Task')
         AND ts BETWEEN ? AND ?
       ORDER BY ts ASC`,
    )
    .all(parentSessionId, windowStart, windowEnd) as Array<{
    tool_use_id: string
    ts: string
  }>

  // Pair candidates with subagents in temporal order — Claude Code dispatches
  // Task tool_uses sequentially in the parent's event stream, so the Nth Task
  // call spawns the Nth subagent. Order-based zipping is causally correct AND
  // robust against millisecond-level jitter. Earlier nearest-neighbor approach
  // could cross-bind two parallel dispatches when their relative offsets were
  // smaller than the cross-distance (e.g., A@5ms paired closer to B@1ms than
  // A@0ms even though A spawned A's subagent).
  const candTs = candidates.map((c) => Date.parse(c.ts))
  let candIdx = 0
  for (const sa of subagents) {
    if (!sa.started_at) {
      out.set(sa.agent_id, null)
      continue
    }
    const subTs = Date.parse(sa.started_at)

    // Walk forward through candidates, skipping any whose timestamp is more
    // than tolerance EARLIER than this subagent (those candidates spawned
    // subagents we don't have parsed events for).
    while (candIdx < candidates.length) {
      const ct = candTs[candIdx]
      if (ct === undefined || ct >= subTs - PARENT_LINK_TOLERANCE_MS) break
      candIdx++
    }

    // Pair if the current candidate falls within the tolerance window.
    const curCandTs = candIdx < candidates.length ? candTs[candIdx] : undefined
    const curCand =
      candIdx < candidates.length ? candidates[candIdx] : undefined
    if (
      curCand !== undefined &&
      curCandTs !== undefined &&
      Math.abs(curCandTs - subTs) <= PARENT_LINK_TOLERANCE_MS
    ) {
      out.set(sa.agent_id, curCand.tool_use_id)
      candIdx++
    } else {
      out.set(sa.agent_id, null)
    }
  }
  return out
}

interface ModelPricing {
  input_per_mtok: number
  output_per_mtok: number
  cache_create_per_mtok: number
  cache_read_per_mtok: number
}

// Per-MTok USD pricing snapshot for headline Claude models. Sourced from
// public Anthropic pricing as of writing; intentionally conservative — the
// dashboard surfaces rough cost, not invoice-grade truth. Unknown models
// return null; UI can decide to show "—".
const PRICING: Record<string, ModelPricing> = {
  'claude-opus-4-7': {
    input_per_mtok: 15,
    output_per_mtok: 75,
    cache_create_per_mtok: 18.75,
    cache_read_per_mtok: 1.5,
  },
  'claude-opus-4-6': {
    input_per_mtok: 15,
    output_per_mtok: 75,
    cache_create_per_mtok: 18.75,
    cache_read_per_mtok: 1.5,
  },
  'claude-sonnet-4-6': {
    input_per_mtok: 3,
    output_per_mtok: 15,
    cache_create_per_mtok: 3.75,
    cache_read_per_mtok: 0.3,
  },
  'claude-sonnet-4-5': {
    input_per_mtok: 3,
    output_per_mtok: 15,
    cache_create_per_mtok: 3.75,
    cache_read_per_mtok: 0.3,
  },
  'claude-haiku-4-5': {
    input_per_mtok: 0.8,
    output_per_mtok: 4,
    cache_create_per_mtok: 1,
    cache_read_per_mtok: 0.08,
  },
}

function computeCostUsd(
  model: string | null,
  inp: number,
  out: number,
  cc: number,
  cr: number,
): number | null {
  if (!model) return null
  // Strip date suffix and instance suffix ("claude-sonnet-4-6-20250101" → "claude-sonnet-4-6")
  const key = model
    .replace(/-\d{8}$/, '')
    .replace(/\[[^\]]+\]$/, '')
    .trim()
  const p = PRICING[key]
  if (!p) return null
  const cost =
    (inp * p.input_per_mtok +
      out * p.output_per_mtok +
      cc * p.cache_create_per_mtok +
      cr * p.cache_read_per_mtok) /
    1_000_000
  return Math.round(cost * 10000) / 10000 // 4 decimal precision
}

/**
 * Parse a single subagent JSONL into a rollup. Returns null if the file
 * is unreadable or the filename doesn't match the conventional shape.
 */
export function parseSubagentFile(
  jsonlPath: string,
  parentSessionId: string,
  fileMtimeMs: number,
): SubagentRollup | null {
  const filename = jsonlPath.split('/').pop() ?? ''
  if (!AGENT_FILENAME_RE.test(filename)) return null
  const agentId = filename.replace(/^agent-/i, '').replace(/\.jsonl$/i, '')
  if (!agentId) return null

  let bytes: Buffer
  try {
    bytes = readFileSync(jsonlPath)
  } catch {
    return null
  }

  // Optional sibling .meta.json
  let agentType: string | null = null
  let description: string | null = null
  const metaPath = jsonlPath.replace(/\.jsonl$/i, '.meta.json')
  try {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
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
    const line = bytes.toString('utf8', cursor, nl)
    cursor = nl + 1
    if (!line) continue

    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    eventCount++
    const ts = typeof obj.timestamp === 'string' ? obj.timestamp : undefined
    if (ts) {
      if (!firstTs) firstTs = ts
      lastTs = ts
    }
    if (typeof obj.cwd === 'string' && !cwd) cwd = obj.cwd

    const msg = obj.message as Record<string, unknown> | undefined
    if (msg) {
      if (typeof msg.model === 'string' && !model) model = msg.model
      // Capture first user text as a description fallback if .meta.json is missing
      if (
        !description &&
        obj.type === 'user' &&
        typeof msg.content === 'string'
      ) {
        firstUserText = (msg.content as string).slice(0, 200)
      } else if (
        !description &&
        obj.type === 'user' &&
        Array.isArray(msg.content)
      ) {
        for (const block of msg.content as Array<Record<string, unknown>>) {
          if (block.type === 'text' && typeof block.text === 'string') {
            firstUserText ??= block.text.slice(0, 200)
            break
          }
        }
      }
      const usage = msg.usage as Record<string, number> | undefined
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
    cost_usd: computeCostUsd(
      model,
      inputTokens,
      outputTokens,
      cacheCreateTokens,
      cacheReadTokens,
    ),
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
export function syncSubagents(
  db: Database,
  // Optional override for tests; production code calls without this arg.
  projectsRoot: string = DEFAULT_PROJECTS_ROOT,
): {
  upserted: number
  skipped_unchanged: number
  skipped_invalid: number
  errors: number
} {
  let upserted = 0
  let skippedUnchanged = 0
  let skippedInvalid = 0
  let errors = 0

  let projectDirs: string[]
  try {
    projectDirs = readdirSync(projectsRoot)
  } catch {
    return {
      upserted,
      skipped_unchanged: skippedUnchanged,
      skipped_invalid: skippedInvalid,
      errors,
    } // no projects dir
  }

  // Existing rows' mtimes — used to skip files that haven't changed
  const existingMtimes = new Map<string, number>()
  for (const row of db
    .query(`SELECT agent_id, file_mtime_ms FROM subagent_sessions`)
    .all() as Array<{ agent_id: string; file_mtime_ms: number }>) {
    existingMtimes.set(row.agent_id, row.file_mtime_ms)
  }

  // Pre-collect: parentSessionId → list of (file, mtime) we need to (re)parse
  const toParseByParent = new Map<
    string,
    Array<{ filepath: string; mtime_ms: number; agent_id: string }>
  >()

  for (const projDir of projectDirs) {
    const projPath = join(projectsRoot, projDir)
    let projEntries: string[]
    try {
      projEntries = readdirSync(projPath)
    } catch {
      continue
    }

    for (const entry of projEntries) {
      const sessionDir = join(projPath, entry)
      let sub: string[]
      try {
        const sessStat = statSync(sessionDir)
        if (!sessStat.isDirectory()) continue
        sub = readdirSync(join(sessionDir, 'subagents'))
      } catch {
        continue
      }

      const parentSessionId = entry

      for (const agentFile of sub) {
        // Silent skip for non-jsonl siblings (.meta.json, etc.) — these aren't
        // attempts at being subagent files, just data Claude Code writes alongside.
        if (!agentFile.endsWith('.jsonl')) continue
        if (!AGENT_FILENAME_RE.test(agentFile)) {
          skippedInvalid++
          continue
        }
        const fullPath = join(sessionDir, 'subagents', agentFile)
        const agentId = agentFile
          .replace(/^agent-/i, '')
          .replace(/\.jsonl$/i, '')

        let mtimeMs: number
        try {
          mtimeMs = statSync(fullPath).mtimeMs
        } catch {
          errors++
          continue
        }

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

  // Parse + assign + write per parent so the stable parent_tool_use_id assignment
  // sees ALL subagents in the same parent at once. Whole batch in a single
  // db.transaction so SQLite groups the writes.
  const stmt = db.prepare(`
    INSERT INTO subagent_sessions (
      agent_id, parent_session_id, parent_tool_use_id,
      agent_type, description, cwd, model,
      started_at, ended_at,
      input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
      total_tokens, effective_tokens, cost_usd,
      duration_ms, event_count,
      jsonl_path, file_mtime_ms, synced_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
  `)

  const nowIso = new Date().toISOString()

  // Build batch: for each parent, parse all dirty files then assign in one go
  const batch: Array<{
    rollup: SubagentRollup
    sortedKey: number
  }> = []

  for (const [parentSessionId, files] of toParseByParent) {
    const rollups: SubagentRollup[] = []
    for (const f of files) {
      const r = parseSubagentFile(f.filepath, parentSessionId, f.mtime_ms)
      if (!r) {
        skippedInvalid++
        continue
      }
      rollups.push(r)
    }

    // Sort by started_at ASC for stable assignment — newer/null-ts subagents go last.
    rollups.sort((a, b) => {
      const ax = a.started_at
        ? Date.parse(a.started_at)
        : Number.POSITIVE_INFINITY
      const bx = b.started_at
        ? Date.parse(b.started_at)
        : Number.POSITIVE_INFINITY
      return ax - bx
    })

    const assignments = assignParentToolUseIds(
      db,
      parentSessionId,
      rollups.map((r) => ({ agent_id: r.agent_id, started_at: r.started_at })),
    )
    for (const r of rollups) {
      r.parent_tool_use_id = assignments.get(r.agent_id) ?? null
      batch.push({
        rollup: r,
        sortedKey: r.started_at ? Date.parse(r.started_at) : 0,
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
  const writeBatch = db.transaction(() => {
    for (const item of batch) {
      const r = item.rollup
      try {
        stmt.run(
          r.agent_id,
          r.parent_session_id,
          r.parent_tool_use_id,
          r.agent_type,
          r.description,
          r.cwd,
          r.model,
          r.started_at,
          r.ended_at,
          r.input_tokens,
          r.output_tokens,
          r.cache_read_tokens,
          r.cache_create_tokens,
          r.total_tokens,
          r.effective_tokens,
          r.cost_usd,
          r.duration_ms,
          r.event_count,
          r.jsonl_path,
          r.file_mtime_ms,
          nowIso,
        )
        upserted++
      } catch (_err) {
        errors++
      }
    }
  })

  writeBatch()

  return {
    upserted,
    skipped_unchanged: skippedUnchanged,
    skipped_invalid: skippedInvalid,
    errors,
  }
}
