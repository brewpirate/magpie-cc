/**
 * On-demand JSONL session reader for the session-detail page (#11).
 *
 * Separate from sync_sessions.ts — sync extracts rollups (sessions, tool_calls,
 * token_usage); this reader pulls full message bodies on demand for the
 * conversation viewer. Same source files, different consumer, no shared state.
 *
 * Caches parsed events in memory keyed by (filepath, mtime). Reattach reads
 * tail-only (mtime advanced). Bounded by entry count for v1 — switch to
 * byte-bounded LRU when (if) memory becomes a real constraint.
 */

import { listEntries, readBytes, stat } from '@helios/core/fs'
import { join } from 'node:path'
import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { config } from '../config'

/**
 * Single decoder reused per parse for byte-range UTF-8 slicing. Uint8Array
 * has no `.toString('utf8', start, end)` (that's Buffer-specific), so
 * `new TextDecoder().decode(bytes.subarray(start, end))` is the replacement
 * for the per-line decode loop in parseChunk.
 */
const utf8Decoder = new TextDecoder()

const PathRowSchema = z.object({ path: z.string() })
const JsonlPathRowSchema = z.object({ jsonl_path: z.string() })

/**
 * Normalised event row produced by parsing a session JSONL line. Mirrors
 * the Claude Code wire shape closely enough that downstream consumers
 * (timeline, conversation pane, sync) can treat one ParsedEvent as one
 * row regardless of which JSONL version emitted it. Optional fields are
 * those that may be absent on older session shapes; consumers should
 * default to null/undefined rather than throwing.
 */
export interface ParsedEvent {
  /** Stable identifier from the JSONL line */
  uuid?: string
  /** Parent UUID for threading user/assistant turns */
  parentUuid?: string | null
  /** Parent tool_use_id when this event is a subagent's first system message */
  parentToolUseId?: string | null
  /** Top-level event type — `user`, `assistant`, `system`, `attachment`, etc. */
  type: string
  /** Wall-clock timestamp from the writer */
  timestamp?: string
  /** Computed: ms since epoch (for fast range filtering) */
  ts_ms?: number
  /**
   * Fork provenance pointer — populated by Claude Code on every line of a
   * forked session that was copied from its root at branch time
   * (`/branch`, `/rewind`, or `--fork-session`). `messageUuid` is the
   * branch-point uuid in the root session. Issue #175.
   */
  forkedFrom?: { sessionId: string; messageUuid: string } | null
  /** Per-line message payload — present on user/assistant lines */
  message?: {
    role?: string
    content?: unknown
    usage?: {
      input_tokens?: number
      output_tokens?: number
      cache_read_input_tokens?: number
      cache_creation_input_tokens?: number
    }
  }
  /** Index of this event in the cached stream (0-based) */
  event_index: number
  /** Raw byte offset in the source JSONL — used for tail re-parse */
  byte_offset: number
  /** Pass-through for other top-level keys (cwd, gitBranch, version, etc.) */
  [extraField: string]: unknown
}

interface CachedSession {
  filepath: string
  mtime_ms: number
  size_bytes: number
  events: ParsedEvent[]
  /** Byte offset to start the next tail-parse from */
  next_offset: number
  /** Coarse timestamp index — minute_ms → event_index of first event in that minute */
  minute_index: Array<{ minute_ms: number; event_index: number }>
}

const CACHE_MAX_ENTRIES = 10
const cache = new Map<string, CachedSession>() // filepath → cache entry

interface ReadOptions {
  /** Inclusive lower bound on timestamp (epoch ms) */
  from_ms?: number
  /** Inclusive upper bound on timestamp (epoch ms) */
  to_ms?: number
  /** Cap on number of events returned */
  limit?: number
  /** Skip the first N matching events */
  offset?: number
}

/**
 * Resolve a session_id to its JSONL filepath. Uses the existing jsonl_offsets
 * table (populated by sync) for fast lookup; falls back to a directory scan
 * if the session isn't in the table yet.
 */
export async function findSessionFile(
  db: SqliteAdapter,
  sessionId: string,
): Promise<string | null> {
  const findJsonlPathForSession = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: PathRowSchema,
    sql: 'SELECT path FROM jsonl_offsets WHERE session_id = $session_id LIMIT 1',
  })
  const row = findJsonlPathForSession.one({ session_id: sessionId })
  if (row?.path) return row.path

  // Fallback: scan ~/.claude/projects/*/<session>.jsonl
  const root = config.claudeProjectsDir
  // listEntries returns [] on a missing root dir, matching the
  // pre-migration readdirSync try/catch behavior.
  const projects = await listEntries(root)
  const target = `${sessionId}.jsonl`
  for (const project of projects) {
    const candidate = join(root, project.name, target)
    const candidateStat = await stat(candidate)
    if (candidateStat) return candidate
    // null = missing, keep looking
  }
  return null
}

function parseLine(
  line: string,
  byteOffset: number,
  eventIndex: number,
): ParsedEvent | null {
  if (!line) return null
  let parsedLine: Record<string, unknown>
  try {
    parsedLine = JSON.parse(line) as Record<string, unknown>
  } catch {
    return null // tolerate trailing partial line during active session writes
  }
  const timestamp =
    typeof parsedLine.timestamp === 'string' ? parsedLine.timestamp : undefined
  const tsMs = timestamp ? Date.parse(timestamp) : undefined
  return {
    ...(parsedLine as Record<string, unknown>),
    type: typeof parsedLine.type === 'string' ? parsedLine.type : 'unknown',
    timestamp,
    ts_ms: Number.isFinite(tsMs) ? tsMs : undefined,
    event_index: eventIndex,
    byte_offset: byteOffset,
  } as ParsedEvent
}

function buildMinuteIndex(
  events: ParsedEvent[],
): CachedSession['minute_index'] {
  const minuteIndex: CachedSession['minute_index'] = []
  let lastMinute = -1
  for (const event of events) {
    if (event.ts_ms == null) continue
    const minute = Math.floor(event.ts_ms / 60_000)
    if (minute !== lastMinute) {
      minuteIndex.push({
        minute_ms: minute * 60_000,
        event_index: event.event_index,
      })
      lastMinute = minute
    }
  }
  return minuteIndex
}

/**
 * Parse JSONL bytes into events, starting from `startEventIndex` and
 * `startByteOffset` for an append/tail.
 */
function parseChunk(
  bytes: Uint8Array,
  startEventIndex: number,
  startByteOffset: number,
): { events: ParsedEvent[]; nextOffset: number } {
  const events: ParsedEvent[] = []
  let cursor = 0
  let eventIndex = startEventIndex

  // Process full lines only; if the chunk ends mid-line (active session still writing),
  // leave that partial line for the next read.
  while (cursor < bytes.length) {
    const newlineAt = bytes.indexOf(0x0a, cursor) // '\n'
    if (newlineAt === -1) break // partial trailing line — skip until next read sees it complete
    const line = utf8Decoder.decode(bytes.subarray(cursor, newlineAt))
    const event = parseLine(line, startByteOffset + cursor, eventIndex)
    if (event) {
      events.push(event)
      eventIndex++
    }
    cursor = newlineAt + 1
  }
  return { events, nextOffset: startByteOffset + cursor }
}

/**
 * Internal: read events from a JSONL filepath with cache-aware semantics.
 * Used by both readSession (looks up by session_id) and readSubagent (looks up
 * by agent_id). The cache is keyed on filepath so they share invalidation
 * automatically.
 */
async function readByFilepath(
  filepath: string,
  options: ReadOptions = {},
): Promise<{ events: ParsedEvent[]; total: number; filepath: string } | null> {
  // The facade `stat` returns null on ENOENT and throws on other errors —
  // exactly the 404 vs 5xx split this layer needs.
  const fileStat = await stat(filepath)
  if (fileStat === null) return null

  const mtimeMs = fileStat.mtimeMs
  const sizeBytes = fileStat.size
  let entry = cache.get(filepath)

  if (entry && entry.mtime_ms === mtimeMs && entry.size_bytes === sizeBytes) {
    // Cache is current — no work
  } else if (
    entry &&
    entry.size_bytes < sizeBytes &&
    entry.mtime_ms <= mtimeMs
  ) {
    // Tail-append: file grew, mtime moved forward
    const fd = await readBytes(filepath)
    const tailBytes = fd.subarray(entry.next_offset)
    const { events: tailEvents, nextOffset } = parseChunk(
      tailBytes,
      entry.events.length,
      entry.next_offset,
    )
    entry.events.push(...tailEvents)
    entry.next_offset = nextOffset
    entry.mtime_ms = mtimeMs
    entry.size_bytes = sizeBytes
    entry.minute_index = buildMinuteIndex(entry.events)
  } else {
    // First read OR file rotated/shrank — full re-parse
    const fd = await readBytes(filepath)
    const { events, nextOffset } = parseChunk(fd, 0, 0)
    entry = {
      filepath,
      mtime_ms: mtimeMs,
      size_bytes: sizeBytes,
      events,
      next_offset: nextOffset,
      minute_index: buildMinuteIndex(events),
    }
    cache.set(filepath, entry)

    // LRU eviction by entry count
    if (cache.size > CACHE_MAX_ENTRIES) {
      const oldestKey = cache.keys().next().value
      if (oldestKey) cache.delete(oldestKey)
    }
  }

  // Apply filters
  let filtered = entry.events
  if (options.from_ms != null || options.to_ms != null) {
    const from = options.from_ms ?? -Infinity
    const to = options.to_ms ?? Infinity
    filtered = filtered.filter(
      (event) =>
        event.ts_ms != null && event.ts_ms >= from && event.ts_ms <= to,
    )
  }
  const total = filtered.length

  if (options.offset) filtered = filtered.slice(options.offset)
  if (options.limit != null) filtered = filtered.slice(0, options.limit)

  return { events: filtered, total, filepath }
}

/**
 * Get parsed events for a session, with optional time-range and pagination
 * filtering. Cache-aware: full-parse on first hit, tail-append on subsequent
 * hits with advanced mtime.
 */
export async function readSession(
  db: SqliteAdapter,
  sessionId: string,
  options: ReadOptions = {},
): Promise<{ events: ParsedEvent[]; total: number; filepath: string } | null> {
  const filepath = await findSessionFile(db, sessionId)
  if (!filepath) return null
  return await readByFilepath(filepath, options)
}

/**
 * Get parsed events for a subagent (Task tool spawn). Looks up `jsonl_path`
 * from `subagent_sessions`, then delegates to the same cache machinery as
 * readSession. Note that subagent JSONLs use the parent's `sessionId` field,
 * so we cannot reuse `readSession(db, sessionId)` for them — agent_id is the
 * unique key.
 */
export async function readSubagent(
  db: SqliteAdapter,
  agentId: string,
  options: ReadOptions = {},
): Promise<{ events: ParsedEvent[]; total: number; filepath: string } | null> {
  const findSubagentJsonlPath = defineQuery({
    db,
    params: z.object({ agent_id: z.string() }),
    result: JsonlPathRowSchema,
    sql: 'SELECT jsonl_path FROM subagent_sessions WHERE agent_id = $agent_id LIMIT 1',
  })
  const row = findSubagentJsonlPath.one({ agent_id: agentId })
  if (!row) return null
  return await readByFilepath(row.jsonl_path, options)
}
