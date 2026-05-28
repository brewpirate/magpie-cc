import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'

/** Max length of a normalized error stem before it's truncated with an ellipsis — keeps long stack frames from dominating the group key. */
const STEM_MAX_LENGTH = 200
/** How many example session IDs to attach per stem in the report (just enough to investigate, not the full list). */
const SAMPLE_SESSION_LIMIT = 3
/** How many top correlated tools to surface per stem in the report. */
const TOP_TOOLS_LIMIT = 5
/** How many top correlated MCP servers to surface per stem in the report. */
const TOP_MCP_LIMIT = 5
/** Milliseconds per day — used to convert the `daysWindow` filter into a timestamp cutoff. */
const MS_PER_DAY = 86_400_000
/** Scale factor for rounding a percentage to one decimal place (`Math.round(pct * 1000) / 10`). */
const PERCENT_TENTHS = 1000

/**
 * Replacement order matters: UUID first (otherwise inner digit runs would be
 * caught by the long-digit regex), then timestamps, then hex, then paths,
 * then bare line:col tails, then long digit runs. Each regex is tight enough
 * to avoid clobbering legitimate text — `\b` boundaries on numbers keep short
 * values like HTTP status codes (429, 500) intact for triage.
 */
const UUID_REGEX =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
/** Matches ISO-8601 timestamps — redacted to `<TS>` so per-occurrence times don't split a stem. */
const ISO_TIMESTAMP_REGEX = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g
/** Matches `0x…` hex addresses — redacted to `<HEX>` so pointer values don't split a stem. */
const HEX_REGEX = /\b0x[0-9a-fA-F]+\b/g
/** Matches source file paths (by known extension) — redacted to `<PATH>` so machine-specific dirs don't split a stem. */
const PATH_REGEX = /\/[\w./-]+\.(?:ts|tsx|js|jsx|json|md|sql|py|sh)/g
/** Matches a bare `:line:col` tail — stripped entirely since position varies between otherwise-identical errors. */
const LINE_COL_REGEX = /:\d+:\d+/g
/** Matches digit runs of 4+ — redacted to `<N>` (short numbers like HTTP codes are kept; see the order note above). */
const LONG_DIGIT_REGEX = /\b\d{4,}\b/g
/** Matches any whitespace run — collapsed to a single space so formatting differences don't split a stem. */
const WHITESPACE_REGEX = /\s+/g

/**
 * Collapse a raw error message to a stem suitable for grouping repeated
 * occurrences of the same underlying failure. Strips dynamic noise (UUIDs,
 * hex addresses, ISO timestamps, file paths, bare line:col references, long
 * digit runs) while preserving short numbers that carry triage signal
 * (HTTP status codes, attempt counters). Truncates to {@link STEM_MAX_LENGTH}
 * so very long stack frames don't dominate the group key.
 */
export function normalizeErrorStem(message: string): string {
  if (message === '') return ''
  let stem = message
  stem = stem.replace(UUID_REGEX, '<UUID>')
  stem = stem.replace(ISO_TIMESTAMP_REGEX, '<TS>')
  stem = stem.replace(HEX_REGEX, '<HEX>')
  stem = stem.replace(PATH_REGEX, '<PATH>')
  stem = stem.replace(LINE_COL_REGEX, '')
  stem = stem.replace(LONG_DIGIT_REGEX, '<N>')
  stem = stem.replace(WHITESPACE_REGEX, ' ').trim()
  if (stem.length > STEM_MAX_LENGTH) {
    return `${stem.slice(0, STEM_MAX_LENGTH)}…`
  }
  return stem
}

const NameCountSchema = z.object({
  name: z.string(),
  count: z.number(),
})

const StemSummarySchema = z.object({
  stem: z.string(),
  count: z.number(),
  pctOfTotal: z.number(),
  sampleMessage: z.string(),
  uniqueSessions: z.number(),
  topTools: z.array(NameCountSchema),
  topMcpServers: z.array(NameCountSchema),
  sampleSessionIds: z.array(z.string()),
  firstSeen: z.string(),
  lastSeen: z.string(),
})

/**
 * Shape of a one-pass `internal_error` triage report. Returned by
 * {@link triageInternalErrors} and consumed by
 * {@link formatTriageReportMarkdown}. Use `.parse()` only when the report
 * crosses an untrusted boundary (e.g. deserialised from disk or the wire) —
 * the in-process call from script → formatter is type-safe and doesn't need
 * runtime validation.
 */
export const InternalErrorTriageReportSchema = z.object({
  windowDays: z.number(),
  totalErrors: z.number(),
  distinctStems: z.number(),
  stems: z.array(StemSummarySchema),
})
export type InternalErrorTriageReport = z.infer<
  typeof InternalErrorTriageReportSchema
>

/**
 * Options for {@link triageInternalErrors}. Pass `daysWindow: 0` to aggregate
 * over all time; any positive value filters rows whose `timestamp` is within
 * the last N days. `topStems` caps the number of stem groups in the report —
 * distinctStems still reflects the full set so callers know how much was
 * truncated.
 */
export interface TriageInternalErrorsOpts {
  db: SqliteAdapter
  daysWindow: number
  topStems: number
}

const RawErrorRowSchema = z.object({
  error_message: z.string(),
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  mcp_server_name: z.string().nullable(),
  timestamp: z.iso.datetime(),
})

/**
 * Mutable accumulator for one error stem during the single-pass aggregation.
 * The `Map`s tally per-session and per-tool/MCP counts as rows stream in;
 * `firstSeen`/`lastSeen` widen as earlier/later timestamps are encountered.
 * Collapsed into the public {@link StemSummarySchema} shape at the end.
 */
interface StemBucket {
  stem: string
  count: number
  sampleMessage: string
  sessions: Map<string, number>
  tools: Map<string, number>
  mcpServers: Map<string, number>
  firstSeen: string
  lastSeen: string
}

/**
 * One-pass aggregation of `internal_error` rows. Pulls every matching row
 * once, groups in JS by {@link normalizeErrorStem}, and surfaces per-stem
 * session and tool/MCP correlations. Only rows with a populated
 * `error_message` are considered — the historical NULLs from before PR #24
 * carry no signal for stem grouping.
 *
 * Single-query design beats N+1 follow-ups when `internal_error` volume is
 * in the thousands; the SQL surface stays tiny and the aggregation is the
 * only place the schema is touched.
 */
export function triageInternalErrors(
  opts: TriageInternalErrorsOpts,
): InternalErrorTriageReport {
  const { db, daysWindow, topStems } = opts
  // `cutoff_iso` is NULL-guarded so the same handle covers both the
  // unbounded-history scan (daysWindow === 0) and the time-windowed
  // variant. Computing the cutoff once in JS keeps the SQL static
  // regardless of branch.
  const cutoffIso: string | null =
    daysWindow > 0
      ? new Date(Date.now() - daysWindow * MS_PER_DAY).toISOString()
      : null
  const listInternalErrors = defineQuery({
    db,
    params: z.object({ cutoff_iso: z.string().nullable() }),
    result: RawErrorRowSchema,
    sql: `SELECT error_message, session_id, tool_name, mcp_server_name, timestamp
          FROM otel_events
          WHERE event_name = 'internal_error'
            AND error_message IS NOT NULL
            AND ($cutoff_iso IS NULL OR timestamp >= $cutoff_iso)
          ORDER BY timestamp ASC`,
  })
  const rows = listInternalErrors.all({ cutoff_iso: cutoffIso })

  const buckets = new Map<string, StemBucket>()
  for (const row of rows) {
    const stem = normalizeErrorStem(row.error_message)
    let bucket = buckets.get(stem)
    if (!bucket) {
      bucket = {
        stem,
        count: 0,
        sampleMessage: row.error_message,
        sessions: new Map(),
        tools: new Map(),
        mcpServers: new Map(),
        firstSeen: row.timestamp,
        lastSeen: row.timestamp,
      }
      buckets.set(stem, bucket)
    }
    bucket.count++
    if (row.timestamp < bucket.firstSeen) bucket.firstSeen = row.timestamp
    if (row.timestamp > bucket.lastSeen) bucket.lastSeen = row.timestamp
    if (row.session_id !== null && row.session_id !== '') {
      bucket.sessions.set(
        row.session_id,
        (bucket.sessions.get(row.session_id) ?? 0) + 1,
      )
    }
    if (row.tool_name !== null && row.tool_name !== '') {
      bucket.tools.set(
        row.tool_name,
        (bucket.tools.get(row.tool_name) ?? 0) + 1,
      )
    }
    if (row.mcp_server_name !== null && row.mcp_server_name !== '') {
      bucket.mcpServers.set(
        row.mcp_server_name,
        (bucket.mcpServers.get(row.mcp_server_name) ?? 0) + 1,
      )
    }
  }

  const totalErrors = rows.length
  const sortedBuckets = Array.from(buckets.values()).sort(
    (left, right) => right.count - left.count,
  )
  const stems = sortedBuckets.slice(0, topStems).map((bucket) => ({
    stem: bucket.stem,
    count: bucket.count,
    pctOfTotal:
      totalErrors === 0
        ? 0
        : Math.round((bucket.count / totalErrors) * PERCENT_TENTHS) / 10,
    sampleMessage: bucket.sampleMessage,
    uniqueSessions: bucket.sessions.size,
    topTools: topNFromMap(bucket.tools, TOP_TOOLS_LIMIT),
    topMcpServers: topNFromMap(bucket.mcpServers, TOP_MCP_LIMIT),
    sampleSessionIds: Array.from(bucket.sessions.keys()).slice(
      0,
      SAMPLE_SESSION_LIMIT,
    ),
    firstSeen: bucket.firstSeen,
    lastSeen: bucket.lastSeen,
  }))

  return {
    windowDays: daysWindow,
    totalErrors,
    distinctStems: buckets.size,
    stems,
  }
}

/**
 * Reduces a `name → count` tally map to the highest-count entries, sorted
 * descending. Used to derive the per-stem `topTools` / `topMcpServers`
 * correlations from the running counts accumulated during the single-pass
 * aggregation.
 */
function topNFromMap(
  source: Map<string, number>,
  limit: number,
): Array<{ name: string; count: number }> {
  return Array.from(source.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, limit)
}

/**
 * Render {@link triageInternalErrors} output as markdown suitable for pasting
 * straight into a GitHub issue comment. Stable, copy-paste friendly format —
 * one section per stem with count, percentage, top tools/MCP servers, sample
 * sessions, and a sample raw message in a fenced block.
 */
export function formatTriageReportMarkdown(
  report: InternalErrorTriageReport,
): string {
  const windowLabel =
    report.windowDays > 0 ? `last ${report.windowDays} days` : 'all time'
  const lines: string[] = []
  lines.push(`# internal_error triage — ${windowLabel}`)
  lines.push('')
  lines.push(`- Total errors: ${report.totalErrors}`)
  lines.push(`- Distinct stems: ${report.distinctStems}`)
  lines.push(`- Window: ${windowLabel}`)
  lines.push('')
  if (report.stems.length === 0) {
    lines.push('No `internal_error` rows with a populated `error_message`.')
    return lines.join('\n')
  }
  lines.push(`## Top ${report.stems.length} stems`)
  lines.push('')
  let rank = 0
  for (const stem of report.stems) {
    rank++
    lines.push(
      `### ${rank}. \`${stem.stem}\` — ${stem.count} events (${stem.pctOfTotal}%)`,
    )
    lines.push(`- Unique sessions: ${stem.uniqueSessions}`)
    lines.push(`- First seen: ${stem.firstSeen}  Last seen: ${stem.lastSeen}`)
    if (stem.topTools.length > 0) {
      lines.push(
        `- Top tools: ${stem.topTools
          .map((tool) => `${tool.name} (${tool.count})`)
          .join(', ')}`,
      )
    }
    if (stem.topMcpServers.length > 0) {
      lines.push(
        `- Top MCP servers: ${stem.topMcpServers
          .map((server) => `${server.name} (${server.count})`)
          .join(', ')}`,
      )
    }
    if (stem.sampleSessionIds.length > 0) {
      lines.push(`- Sample sessions: ${stem.sampleSessionIds.join(', ')}`)
    }
    lines.push('- Sample message:')
    lines.push('  ```')
    const indented = stem.sampleMessage.replace(/\n/g, '\n  ')
    lines.push(`  ${indented}`)
    lines.push('  ```')
    lines.push('')
  }
  return lines.join('\n')
}
