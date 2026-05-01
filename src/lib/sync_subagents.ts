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
 */
import {
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { Database } from "bun:sqlite";
import { execWrite } from "../db";

const PROJECTS_ROOT = join(homedir(), ".claude", "projects");
// Match parent's Task tool_use within this window (subagent first-event - parent tool_use)
const PARENT_LINK_TOLERANCE_MS = 2_000;

interface SubagentRollup {
  agent_id: string;
  parent_session_id: string;
  parent_tool_use_id: string | null;
  agent_type: string | null;
  description: string | null;
  cwd: string | null;
  started_at: string | null;
  ended_at: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_create_tokens: number;
  total_tokens: number;
  effective_tokens: number;
  duration_ms: number | null;
  event_count: number;
  jsonl_path: string;
}

/**
 * Find the parent's Task tool_use_id whose timestamp is closest (within
 * tolerance) to the subagent's first-event timestamp. Returns null if no
 * match is found within the window.
 */
function findParentToolUseId(
  db: Database,
  parentSessionId: string,
  subagentStartedAt: string,
): string | null {
  const startMs = Date.parse(subagentStartedAt);
  if (!Number.isFinite(startMs)) return null;

  // Query tool_calls table — parent sync populates Task tool_use rows there.
  // Look at calls within the tolerance window, pick the closest one.
  const rows = db
    .prepare(
      `SELECT tool_use_id, ts FROM tool_calls
       WHERE session_id = ?
         AND tool_name IN ('Task','Agent')
         AND ts BETWEEN ? AND ?`,
    )
    .all(
      parentSessionId,
      new Date(startMs - PARENT_LINK_TOLERANCE_MS).toISOString(),
      new Date(startMs + PARENT_LINK_TOLERANCE_MS).toISOString(),
    ) as Array<{ tool_use_id: string; ts: string }>;

  if (rows.length === 0) return null;

  let best = rows[0];
  let bestDelta = Math.abs(Date.parse(best.ts) - startMs);
  for (const r of rows.slice(1)) {
    const d = Math.abs(Date.parse(r.ts) - startMs);
    if (d < bestDelta) {
      best = r;
      bestDelta = d;
    }
  }
  return best.tool_use_id;
}

function parseSubagentFile(
  jsonlPath: string,
  parentSessionId: string,
): SubagentRollup | null {
  let bytes: Buffer;
  try {
    bytes = readFileSync(jsonlPath);
  } catch {
    return null;
  }

  // Filename: agent-<hex>.jsonl → agent_id = <hex>
  const filename = jsonlPath.split("/").pop() ?? "";
  const agentId = filename.replace(/^agent-/, "").replace(/\.jsonl$/, "");
  if (!agentId) return null;

  // Optional sibling .meta.json
  let agentType: string | null = null;
  let description: string | null = null;
  const metaPath = jsonlPath.replace(/\.jsonl$/, ".meta.json");
  try {
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as {
      agentType?: string;
      description?: string;
    };
    agentType = meta.agentType ?? null;
    description = meta.description ?? null;
  } catch {
    /* meta is optional */
  }

  let cwd: string | null = null;
  let firstTs: string | null = null;
  let lastTs: string | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheCreateTokens = 0;
  let eventCount = 0;

  // Line-by-line parse without loading all into memory
  let cursor = 0;
  while (cursor < bytes.length) {
    const nl = bytes.indexOf(0x0a, cursor);
    if (nl === -1) break;
    const line = bytes.toString("utf8", cursor, nl);
    cursor = nl + 1;
    if (!line) continue;

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    eventCount++;
    const ts = typeof obj.timestamp === "string" ? obj.timestamp : undefined;
    if (ts) {
      if (!firstTs) firstTs = ts;
      lastTs = ts;
    }
    if (typeof obj.cwd === "string" && !cwd) cwd = obj.cwd;

    const msg = obj.message as Record<string, unknown> | undefined;
    const usage = msg?.usage as Record<string, number> | undefined;
    if (usage) {
      inputTokens += usage.input_tokens ?? 0;
      outputTokens += usage.output_tokens ?? 0;
      cacheReadTokens += usage.cache_read_input_tokens ?? 0;
      cacheCreateTokens += usage.cache_creation_input_tokens ?? 0;
    }
  }

  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheCreateTokens;
  // Match the convention in sessions.effective_tokens: cost-equivalent excludes
  // cache_read (priced at ~10%); here we include input + output + cache_create
  const effectiveTokens = inputTokens + outputTokens + cacheCreateTokens;

  const durationMs =
    firstTs && lastTs
      ? Math.max(0, Date.parse(lastTs) - Date.parse(firstTs))
      : null;

  return {
    agent_id: agentId,
    parent_session_id: parentSessionId,
    parent_tool_use_id: null, // filled in after parsing using tool_calls lookup
    agent_type: agentType,
    description,
    cwd,
    started_at: firstTs,
    ended_at: lastTs,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_read_tokens: cacheReadTokens,
    cache_create_tokens: cacheCreateTokens,
    total_tokens: totalTokens,
    effective_tokens: effectiveTokens,
    duration_ms: durationMs,
    event_count: eventCount,
    jsonl_path: jsonlPath,
  };
}

/**
 * Walk every project's per-session subagents/ subdir, parse every agent-*.jsonl
 * found, link to parent tool_use by timestamp, upsert into subagent_sessions.
 *
 * Idempotent — safe to run repeatedly. Re-parses each file fully (subagent
 * JSONLs are bounded in size, this is fast enough for a 120s sync cadence).
 */
export function syncSubagents(db: Database): { upserted: number; skipped: number } {
  let upserted = 0;
  let skipped = 0;

  let projectDirs: string[];
  try {
    projectDirs = readdirSync(PROJECTS_ROOT);
  } catch {
    return { upserted, skipped }; // no projects dir
  }

  const stmt = db.prepare(`
    INSERT INTO subagent_sessions (
      agent_id, parent_session_id, parent_tool_use_id,
      agent_type, description, cwd,
      started_at, ended_at,
      input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
      total_tokens, effective_tokens, duration_ms, event_count,
      jsonl_path, synced_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(agent_id) DO UPDATE SET
      parent_session_id = excluded.parent_session_id,
      parent_tool_use_id = excluded.parent_tool_use_id,
      agent_type = excluded.agent_type,
      description = excluded.description,
      cwd = excluded.cwd,
      started_at = excluded.started_at,
      ended_at = excluded.ended_at,
      input_tokens = excluded.input_tokens,
      output_tokens = excluded.output_tokens,
      cache_read_tokens = excluded.cache_read_tokens,
      cache_create_tokens = excluded.cache_create_tokens,
      total_tokens = excluded.total_tokens,
      effective_tokens = excluded.effective_tokens,
      duration_ms = excluded.duration_ms,
      event_count = excluded.event_count,
      jsonl_path = excluded.jsonl_path,
      synced_at = excluded.synced_at
  `);

  const nowIso = new Date().toISOString();

  for (const projDir of projectDirs) {
    const projPath = join(PROJECTS_ROOT, projDir);
    let projEntries: string[];
    try {
      projEntries = readdirSync(projPath);
    } catch {
      continue;
    }

    // Sub-dirs of the form <session-id>/subagents
    for (const entry of projEntries) {
      const sessionDir = join(projPath, entry);
      let sub: string[];
      try {
        const sessStat = statSync(sessionDir);
        if (!sessStat.isDirectory()) continue;
        sub = readdirSync(join(sessionDir, "subagents"));
      } catch {
        continue;
      }

      const parentSessionId = entry; // dir name = parent session id

      for (const agentFile of sub) {
        if (!agentFile.endsWith(".jsonl")) continue;
        const fullPath = join(sessionDir, "subagents", agentFile);

        const rollup = parseSubagentFile(fullPath, parentSessionId);
        if (!rollup) {
          skipped++;
          continue;
        }
        if (rollup.started_at) {
          rollup.parent_tool_use_id = findParentToolUseId(
            db,
            parentSessionId,
            rollup.started_at,
          );
        }

        try {
          execWrite(db, () => {
            stmt.run(
              rollup.agent_id,
              rollup.parent_session_id,
              rollup.parent_tool_use_id,
              rollup.agent_type,
              rollup.description,
              rollup.cwd,
              rollup.started_at,
              rollup.ended_at,
              rollup.input_tokens,
              rollup.output_tokens,
              rollup.cache_read_tokens,
              rollup.cache_create_tokens,
              rollup.total_tokens,
              rollup.effective_tokens,
              rollup.duration_ms,
              rollup.event_count,
              rollup.jsonl_path,
              nowIso,
            );
          });
          upserted++;
        } catch (err) {
          console.error(`[sync_subagents] write failed for ${rollup.agent_id}:`, err);
          skipped++;
        }
      }
    }
  }

  return { upserted, skipped };
}
