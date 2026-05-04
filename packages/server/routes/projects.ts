import type { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { OpenAPIHono } from '@hono/zod-openapi'
import { dateFilterFor, type Range } from '../lib/daybucket'

/**
 * Pick the value at fractional position `p` from a sorted array. Returns
 * `null` for empty input. Mirrors the same helper in `tool-latency.ts`.
 */
function percentile(sortedValues: readonly number[], p: number): number | null {
  if (sortedValues.length === 0) return null
  const index = Math.min(
    Math.floor(sortedValues.length * p),
    sortedValues.length - 1,
  )
  return sortedValues[index] ?? null
}

// Projects page supports the standard Range presets plus 'all' (no date filter).
type ProjectRange = Range | 'all'

const PROJECT_RANGE_VALUES = ['today', '24h', '7d', '30d', 'all'] as const
const SORT_VALUES = ['recent', 'tokens', 'cost', 'errors', 'sessions'] as const
type SortKey = (typeof SORT_VALUES)[number]

const SORT_COLUMN_MAP: Record<SortKey, string> = {
  recent: 'last_active_at',
  tokens: 'effective_tokens',
  cost: 'cost_usd',
  errors: 'error_count',
  sessions: 'session_count',
} as const

const PROJECT_SESSIONS_LIMIT = 50

/**
 * Compute a short stable hash for a cwd string. Used as URL segment in
 * `/projects/:hash` so we avoid url-encoding special characters in paths.
 */
function cwdHash(cwd: string): string {
  return createHash('sha256').update(cwd).digest('hex').slice(0, 8)
}

/**
 * SQL WHERE clause for filtering sessions by date range. Returns `1=1` for
 * the `'all'` preset so callers can always interpolate the result safely.
 */
function sessionDateFilter(range: ProjectRange): string {
  if (range === 'all') return '1=1'
  return dateFilterFor(range as Range, 'started_at')
}

/**
 * Validate and coerce a raw query string value to a {@link ProjectRange}.
 * Falls back to `'7d'` for unrecognised values.
 */
function parseProjectRange(raw: unknown): ProjectRange {
  if (PROJECT_RANGE_VALUES.includes(raw as ProjectRange))
    return raw as ProjectRange
  return '7d'
}

/**
 * Validate and coerce a raw query string value to a {@link SortKey}.
 * Falls back to `'recent'` for unrecognised values.
 */
function parseSortKey(raw: unknown): SortKey {
  if (SORT_VALUES.includes(raw as SortKey)) return raw as SortKey
  return 'recent'
}

interface ResolveResult {
  cwd: string | null
  found: boolean
}

/**
 * Resolve a short hash back to the original cwd string. Iterates all distinct
 * cwds in the sessions table — cardinality is expected to be <1000 in
 * practice so this is trivially fast. Returns `found: false` when no cwd
 * matches the given hash.
 *
 * Null-cwd sessions are bucketed under the sentinel `'(no cwd)'` — if the
 * hash matches that sentinel, `cwd` is returned as `null`.
 */
function resolveCwdByHash(db: Database, hash: string): ResolveResult {
  const NO_CWD_SENTINEL = '(no cwd)'
  if (cwdHash(NO_CWD_SENTINEL) === hash) return { cwd: null, found: true }
  const rows = db
    .prepare('SELECT DISTINCT cwd FROM sessions WHERE cwd IS NOT NULL')
    .all() as Array<{ cwd: string }>
  for (const row of rows) {
    if (cwdHash(row.cwd) === hash) return { cwd: row.cwd, found: true }
  }
  return { cwd: null, found: false }
}

/**
 * Build a SQL predicate that filters sessions to a single project. Null cwd
 * uses `IS NULL` because `= NULL` never matches in SQL.
 */
function buildCwdClause(cwd: string | null): {
  clause: string
  bindings: string[]
} {
  if (cwd === null) return { clause: 'cwd IS NULL', bindings: [] }
  return { clause: 'cwd = ?', bindings: [cwd] }
}

// ---- Row types (used only within this module) ----

interface ProjectListRow {
  display_cwd: string
  raw_cwd: string | null
  session_count: number
  effective_tokens: number
  cost_usd: number
  error_count: number
  last_active_at: string | null
  is_active: number
}

interface DailyOutcomeRow {
  date: string
  errored: number
  rate_limited: number
  truncated: number
  unfinished: number
  ok: number
  total: number
}

interface ToolAggregateRow {
  tool_name: string
  call_count: number
  max_ms: number
  error_count: number
}

interface ModelRow {
  model: string
  session_count: number
  effective_tokens: number
  cost_usd: number
}

interface CacheDayRow {
  date: string
  cache_read: number
  input_tokens: number
  cache_create: number
}

/**
 * All project endpoints. Mounted at `/api/projects` in `index.ts`.
 */
export function projectsRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  // GET /api/projects?range=&sort=
  app.get('/', (c) => {
    const range = parseProjectRange(c.req.query('range'))
    const sortKey = parseSortKey(c.req.query('sort'))
    const sortColumn = SORT_COLUMN_MAP[sortKey]
    const dateFilter = sessionDateFilter(range)

    const rows = db
      .prepare(
        `SELECT
          COALESCE(s.cwd, '(no cwd)') AS display_cwd,
          s.cwd AS raw_cwd,
          COUNT(DISTINCT s.session_id) AS session_count,
          COALESCE(SUM(s.effective_tokens), 0) AS effective_tokens,
          COALESCE(SUM(s.cost_usd), 0.0) AS cost_usd,
          COALESCE(SUM(s.error_count), 0) AS error_count,
          MAX(s.started_at) AS last_active_at,
          MAX(CASE WHEN lss.updated_at IS NOT NULL AND lss.updated_at >= DATETIME('now', '-5 minutes') THEN 1 ELSE 0 END) AS is_active
        FROM sessions s
        LEFT JOIN live_session_state lss ON lss.session_id = s.session_id
        WHERE ${dateFilter}
        GROUP BY COALESCE(s.cwd, '(no cwd)')
        ORDER BY ${sortColumn} DESC`,
      )
      .all() as ProjectListRow[]

    const projects = rows.map((row) => ({
      hash: cwdHash(row.display_cwd),
      display_cwd: row.display_cwd,
      raw_cwd: row.raw_cwd,
      session_count: row.session_count,
      effective_tokens: row.effective_tokens,
      cost_usd: row.cost_usd,
      error_count: row.error_count,
      last_active_at: row.last_active_at,
      is_active: row.is_active === 1,
    }))

    return c.json({ projects })
  })

  // GET /api/projects/:hash?range=
  app.get('/:hash', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const kpis = db
      .prepare(
        `SELECT
          COUNT(*) AS session_count,
          COALESCE(SUM(effective_tokens), 0) AS effective_tokens,
          COALESCE(SUM(cost_usd), 0.0) AS cost_usd,
          COALESCE(SUM(error_count), 0) AS error_count,
          MAX(started_at) AS last_active_at
        FROM sessions
        WHERE ${cwdClause} AND ${dateFilter}`,
      )
      .get(...cwdBindings) as {
      session_count: number
      effective_tokens: number
      cost_usd: number
      error_count: number
      last_active_at: string | null
    }

    // P95 tool latency across all tool_calls for sessions in this project
    const durations = (
      db
        .prepare(
          `SELECT tc.duration_ms FROM tool_calls tc
           JOIN sessions s ON s.session_id = tc.session_id
           WHERE s.${cwdClause} AND tc.duration_ms IS NOT NULL AND ${dateFilter.replace('started_at', 's.started_at')}
           ORDER BY tc.duration_ms`,
        )
        .all(...cwdBindings) as Array<{ duration_ms: number }>
    ).map((row) => row.duration_ms)

    const displayCwd = cwd === null ? '(no cwd)' : cwd

    return c.json({
      hash,
      display_cwd: displayCwd,
      raw_cwd: cwd,
      ...kpis,
      p95_tool_ms: percentile(durations, 0.95),
    })
  })

  // GET /api/projects/:hash/timeline?range=
  app.get('/:hash/timeline', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const daily = db
      .prepare(
        `SELECT
          DATE(started_at, 'localtime') AS date,
          SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
          SUM(CASE WHEN rate_limit_hit=1 AND error_count=0 THEN 1 ELSE 0 END) AS rate_limited,
          SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
          SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS unfinished,
          SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS ok,
          COUNT(*) AS total
        FROM sessions
        WHERE ${cwdClause} AND ${dateFilter}
        GROUP BY date ORDER BY date`,
      )
      .all(...cwdBindings) as DailyOutcomeRow[]

    return c.json({ daily })
  })

  // GET /api/projects/:hash/tools?range=
  app.get('/:hash/tools', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    // Session date filter applied to the joined sessions table
    const sessionFilter =
      dateFilter === '1=1'
        ? '1=1'
        : dateFilter.replace('started_at', 's.started_at')

    const aggregates = db
      .prepare(
        `SELECT tc.tool_name,
          COUNT(*) AS call_count,
          MAX(tc.duration_ms) AS max_ms,
          SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count
        FROM tool_calls tc
        JOIN sessions s ON s.session_id = tc.session_id
        WHERE s.${cwdClause} AND tc.duration_ms IS NOT NULL AND ${sessionFilter}
        GROUP BY tc.tool_name
        ORDER BY call_count DESC
        LIMIT 20`,
      )
      .all(...cwdBindings) as ToolAggregateRow[]

    const allDurations = db
      .prepare(
        `SELECT tc.tool_name, tc.duration_ms
         FROM tool_calls tc
         JOIN sessions s ON s.session_id = tc.session_id
         WHERE s.${cwdClause} AND tc.duration_ms IS NOT NULL AND ${sessionFilter}
         ORDER BY tc.tool_name, tc.duration_ms`,
      )
      .all(...cwdBindings) as Array<{ tool_name: string; duration_ms: number }>

    const durationsByTool = new Map<string, number[]>()
    for (const row of allDurations) {
      const existing = durationsByTool.get(row.tool_name)
      if (existing !== undefined) {
        existing.push(row.duration_ms)
      } else {
        durationsByTool.set(row.tool_name, [row.duration_ms])
      }
    }

    const tools = aggregates.map((tool) => ({
      tool_name: tool.tool_name,
      call_count: tool.call_count,
      p95_ms: percentile(durationsByTool.get(tool.tool_name) ?? [], 0.95),
      error_rate: tool.call_count > 0 ? tool.error_count / tool.call_count : 0,
    }))

    return c.json({ tools })
  })

  // GET /api/projects/:hash/models?range=
  app.get('/:hash/models', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const models = db
      .prepare(
        `SELECT
          COALESCE(model, 'unknown') AS model,
          COUNT(*) AS session_count,
          COALESCE(SUM(effective_tokens), 0) AS effective_tokens,
          COALESCE(SUM(cost_usd), 0.0) AS cost_usd
        FROM sessions
        WHERE ${cwdClause} AND ${dateFilter}
        GROUP BY model
        ORDER BY effective_tokens DESC`,
      )
      .all(...cwdBindings) as ModelRow[]

    return c.json({ models })
  })

  // GET /api/projects/:hash/cache?range=
  app.get('/:hash/cache', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const rows = db
      .prepare(
        `SELECT
          DATE(started_at, 'localtime') AS date,
          SUM(cache_read_tokens) AS cache_read,
          SUM(input_tokens) AS input_tokens,
          SUM(cache_create_tokens) AS cache_create
        FROM sessions
        WHERE ${cwdClause} AND ${dateFilter}
        GROUP BY date ORDER BY date`,
      )
      .all(...cwdBindings) as CacheDayRow[]

    const daily = rows.map((row) => {
      const totalBillable = row.input_tokens + row.cache_create + row.cache_read
      const hitRate = totalBillable > 0 ? row.cache_read / totalBillable : 0
      return {
        date: row.date,
        hit_rate: hitRate,
        cache_read: row.cache_read,
        total_input: totalBillable,
      }
    })

    const overallCacheRead = rows.reduce((sum, row) => sum + row.cache_read, 0)
    const overallTotal = rows.reduce(
      (sum, row) => sum + row.input_tokens + row.cache_create + row.cache_read,
      0,
    )
    const overallHitRate =
      overallTotal > 0 ? overallCacheRead / overallTotal : 0

    return c.json({ daily, overall_hit_rate: overallHitRate })
  })

  // GET /api/projects/:hash/sessions?page=&limit=
  app.get('/:hash/sessions', (c) => {
    const hash = c.req.param('hash')
    const page = Math.max(1, parseInt(c.req.query('page') ?? '1', 10) || 1)
    const limit = Math.min(
      200,
      Math.max(
        1,
        parseInt(c.req.query('limit') ?? String(PROJECT_SESSIONS_LIMIT), 10) ||
          PROJECT_SESSIONS_LIMIT,
      ),
    )
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)
    const offset = (page - 1) * limit

    const total = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM sessions WHERE ${cwdClause} AND ${dateFilter}`,
        )
        .get(...cwdBindings) as { n: number }
    ).n

    const sessions = db
      .prepare(
        `SELECT session_id, source, cwd, git_branch, model, started_at, ended_at,
          total_tokens, effective_tokens, cost_usd, error_count, stop_reason, title
        FROM sessions
        WHERE ${cwdClause} AND ${dateFilter}
        ORDER BY started_at DESC LIMIT ? OFFSET ?`,
      )
      .all(...cwdBindings, limit, offset)

    return c.json({ total, page, limit, sessions })
  })

  // GET /api/projects/:hash/token-trend?range=
  // Daily avg effective_tokens per session — proxy for session complexity growth.
  // cost_usd is zeroed in this schema version, so tokens are the meaningful signal.
  app.get('/:hash/token-trend', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const daily = db
      .prepare(
        `SELECT date(started_at) AS day,
          COUNT(*) AS session_count,
          CAST(AVG(effective_tokens) AS INTEGER) AS avg_tokens,
          CAST(MAX(effective_tokens) AS INTEGER) AS max_tokens
        FROM sessions
        WHERE ${cwdClause} AND ${dateFilter} AND effective_tokens > 0
        GROUP BY day
        ORDER BY day ASC`,
      )
      .all(...cwdBindings) as Array<{
      day: string
      session_count: number
      avg_tokens: number
      max_tokens: number
    }>

    const totalSessionCount = daily.reduce(
      (sum, row) => sum + row.session_count,
      0,
    )
    const overall =
      daily.length > 0
        ? {
            avg_tokens: Math.round(
              daily.reduce(
                (sum, row) => sum + row.avg_tokens * row.session_count,
                0,
              ) / totalSessionCount,
            ),
            max_tokens: Math.max(...daily.map((row) => row.max_tokens)),
          }
        : { avg_tokens: 0, max_tokens: 0 }

    return c.json({ daily, overall })
  })

  // GET /api/projects/:hash/tool-errors?range=
  // Tools ranked by error count — separate from /tools which ranks by call volume.
  // Uses HAVING to preserve the full denominator for accurate error_rate.
  app.get('/:hash/tool-errors', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const sessionFilter =
      dateFilter === '1=1'
        ? '1=1'
        : dateFilter.replace('started_at', 's.started_at')

    const tools = db
      .prepare(
        `SELECT tc.tool_name,
          COUNT(*) AS total_calls,
          SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count,
          CAST(SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS REAL) / COUNT(*) AS error_rate
        FROM tool_calls tc
        JOIN sessions s ON tc.session_id = s.session_id
        WHERE s.${cwdClause} AND ${sessionFilter}
        GROUP BY tc.tool_name
        HAVING error_count > 0
        ORDER BY error_count DESC
        LIMIT 20`,
      )
      .all(...cwdBindings) as Array<{
      tool_name: string
      total_calls: number
      error_count: number
      error_rate: number
    }>

    return c.json({ tools })
  })

  // GET /api/projects/:hash/subagents?range=
  // Subagent usage breakdown by agent_type, joined via parent_session_id.
  app.get('/:hash/subagents', (c) => {
    const hash = c.req.param('hash')
    const range = parseProjectRange(c.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return c.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const { clause: cwdClause, bindings: cwdBindings } = buildCwdClause(cwd)
    const dateFilter = sessionDateFilter(range)

    const sessionFilter =
      dateFilter === '1=1'
        ? '1=1'
        : dateFilter.replace('started_at', 's.started_at')

    const byType = db
      .prepare(
        `SELECT COALESCE(ss.agent_type, 'unnamed') AS agent_type,
          COUNT(*) AS count,
          CAST(AVG(ss.total_tokens) AS INTEGER) AS avg_tokens,
          CAST(SUM(ss.total_tokens) AS INTEGER) AS total_tokens
        FROM subagent_sessions ss
        JOIN sessions s ON ss.parent_session_id = s.session_id
        WHERE s.${cwdClause} AND ${sessionFilter}
        GROUP BY agent_type
        ORDER BY count DESC
        LIMIT 30`,
      )
      .all(...cwdBindings) as Array<{
      agent_type: string
      count: number
      avg_tokens: number
      total_tokens: number
    }>

    const totalCount = byType.reduce((sum, row) => sum + row.count, 0)
    const totalTokens = byType.reduce((sum, row) => sum + row.total_tokens, 0)

    return c.json({
      by_type: byType,
      total_count: totalCount,
      total_tokens: totalTokens,
    })
  })

  return app
}
