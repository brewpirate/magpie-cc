import { createHash } from 'node:crypto'
import { join, sep as pathSeparator, resolve } from 'node:path'
import { RANGE_PRESETS } from '@helios/core'
import {
  ensureDir,
  exists,
  globFiles,
  readFile,
  renameFileSync,
  unlink,
  writeFile,
} from '@helios/core/fs'
import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { config } from '../config'
import { type Range, type RangeCutoff, rangeCutoffFor } from '../lib/daybucket'
import { CountRowSchema } from '../lib/queries/common'

// ---- Memory file helpers ----

const SAFE_MEMORY_FILENAME_RE = /^[a-z0-9][a-z0-9_-]*\.md$/

function encodedCwdPath(cwd: string): string {
  return cwd.replace(/\//g, '-')
}

function projectMemoryDir(cwd: string): string {
  return join(config.claudeDir, 'projects', encodedCwdPath(cwd), 'memory')
}

function projectMemoryBackupDir(cwd: string): string {
  return join(config.claudeDir, 'memory-backup', encodedCwdPath(cwd))
}

/** Returns resolved path only if filename passes the safe-filename check and stays within dir. */
function safeMemoryPath(directory: string, filename: string): string | null {
  if (!SAFE_MEMORY_FILENAME_RE.test(filename)) return null
  const candidate = resolve(directory, filename)
  if (!candidate.startsWith(resolve(directory) + pathSeparator)) return null
  return candidate
}

/** Derive a safe filename from a human name, deduplicating against existing files. */
const MAX_MEMORY_FILENAME_BASE_LENGTH = 40

function sanitizeFrontmatterValue(value: string): string {
  return value.replace(/[\r\n]/g, ' ').trim()
}

function deriveFilename(name: string, existing: string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, MAX_MEMORY_FILENAME_BASE_LENGTH) || 'memory'
  let candidate = `${base}.md`
  let counter = 2
  while (existing.includes(candidate)) {
    candidate = `${base}_${counter++}.md`
  }
  return candidate
}

/** Parse YAML-style frontmatter from a memory file. Returns empty strings for missing fields. */
function parseMemoryFrontmatter(content: string): {
  name: string
  description: string
  type: string
} {
  const nameMatch = content.match(/^name:\s*(.+)$/m)
  const descMatch = content.match(/^description:\s*(.+)$/m)
  const typeMatch = content.match(/^type:\s*(.+)$/m)
  return {
    name: nameMatch?.[1]?.trim() ?? '',
    description: descMatch?.[1]?.trim() ?? '',
    type: typeMatch?.[1]?.trim() ?? '',
  }
}

/** Extract the body text after the closing --- of the frontmatter block. */
function parseMemoryBody(content: string): string {
  const closingFence = content.indexOf('---', 4)
  if (closingFence === -1) return content
  return content.slice(closingFence + 3).trimStart()
}

/** Serialise frontmatter + body into a memory file string. */
function serializeMemoryFile(options: {
  name: string
  description: string
  type: string
  body: string
}): string {
  const { name, description, type, body } = options
  return `---\nname: ${sanitizeFrontmatterValue(name)}\ndescription: ${sanitizeFrontmatterValue(description)}\ntype: ${sanitizeFrontmatterValue(type)}\n---\n\n${body}`
}

/**
 * Regenerate MEMORY.md to list only the active files in memoryDir. Called
 * after every create/update/disable/enable/delete so the index stays in sync.
 * Writes atomically via a .tmp file + rename.
 */
async function regenerateMemoryIndex(memoryDir: string): Promise<void> {
  const activeFiles: string[] = []
  if (await exists(memoryDir)) {
    for await (const file of globFiles(memoryDir, '*.md')) {
      if (file !== 'MEMORY.md') activeFiles.push(file)
    }
    activeFiles.sort()
  }

  const lines = await Promise.all(
    activeFiles.map(async (file) => {
      const content = await readFile(join(memoryDir, file))
      const { name, description } = parseMemoryFrontmatter(content)
      const displayName = name || file
      return `- [${displayName}](${file})${description ? ` — ${description}` : ''}`
    }),
  )

  const index =
    lines.length > 0
      ? `# Memory Index\n\n${lines.join('\n')}\n`
      : `# Memory Index\n\n_(no active memories)_\n`

  const tmpPath = join(memoryDir, 'MEMORY.md.tmp')
  await writeFile(tmpPath, index)
  renameFileSync(tmpPath, join(memoryDir, 'MEMORY.md'))
}

const MemoryCreateBodySchema = z.object({
  name: z.string().min(1, { error: 'name is required' }),
  description: z.string().default(''),
  type: z.string().default('project'),
  body: z.string().default(''),
})

const MemoryPatchBodySchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  type: z.string().optional(),
  body: z.string().optional(),
})

/**
 * Pick the value at fractional position `fraction` from a sorted array. Returns
 * `null` for empty input. Mirrors the same helper in `tool-latency.ts`.
 */
function percentile(
  sortedValues: readonly number[],
  fraction: number,
): number | null {
  if (sortedValues.length === 0) return null
  const index = Math.min(
    Math.floor(sortedValues.length * fraction),
    sortedValues.length - 1,
  )
  return sortedValues[index] ?? null
}

// Projects page supports the standard Range presets plus 'all' (no date
// filter). `Range | 'all'` is structurally the full core RangePreset union;
// validation reuses the core RANGE_PRESETS list directly.
type ProjectRange = Range | 'all'

const SORT_VALUES = ['recent', 'tokens', 'cost', 'errors', 'sessions'] as const
type SortKey = (typeof SORT_VALUES)[number]

const PROJECT_SESSIONS_LIMIT = 50

/**
 * Compute a short stable hash for a cwd string. Used as URL segment in
 * `/projects/:hash` so we avoid url-encoding special characters in paths.
 */
function cwdHash(cwd: string): string {
  return createHash('sha256').update(cwd).digest('hex').slice(0, 8)
}

/**
 * SQL-evaluated cutoff for the project-page range presets. `'all'`
 * flattens to `{ offsetDays: null, hoursWindow: null }` so the standard
 * NULL-guard pattern collapses to "no filter" for the unbounded case.
 */
function projectRangeCutoffFor(range: ProjectRange): RangeCutoff {
  if (range === 'all') return { offsetDays: null, hoursWindow: null }
  return rangeCutoffFor(range)
}

/**
 * Validate and coerce a raw query string value to a {@link ProjectRange}.
 * Falls back to `'7d'` for unrecognised values.
 */
function parseProjectRange(raw: unknown): ProjectRange {
  if (RANGE_PRESETS.includes(raw as ProjectRange)) return raw as ProjectRange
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
function resolveCwdByHash(db: SqliteAdapter, hash: string): ResolveResult {
  const NO_CWD_SENTINEL = '(no cwd)'
  if (cwdHash(NO_CWD_SENTINEL) === hash) return { cwd: null, found: true }
  const listDistinctNonNullCwds = defineQuery({
    db,
    params: z.object({}),
    result: CwdRowSchema,
    sql: 'SELECT DISTINCT cwd FROM sessions WHERE cwd IS NOT NULL',
  })
  const rows = listDistinctNonNullCwds.all({})
  for (const row of rows) {
    if (cwdHash(row.cwd) === hash) return { cwd: row.cwd, found: true }
  }
  return { cwd: null, found: false }
}

// ---- Row schemas (used only within this module) ----

const ProjectListRowSchema = z.object({
  display_cwd: z.string(),
  raw_cwd: z.string().nullable(),
  session_count: z.number().int(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.iso.datetime().nullable(),
  is_active: z.number().int(),
})

const DailyOutcomeRowSchema = z.object({
  date: z.string(),
  errored: z.number().int(),
  rate_limited: z.number().int(),
  truncated: z.number().int(),
  unfinished: z.number().int(),
  ok: z.number().int(),
  total: z.number().int(),
})

const ToolAggregateRowSchema = z.object({
  tool_name: z.string(),
  call_count: z.number().int(),
  max_ms: z.number().nullable(),
  error_count: z.number().int(),
})

const ModelRowSchema = z.object({
  model: z.string(),
  session_count: z.number().int(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
})

const CacheDayRowSchema = z.object({
  date: z.string(),
  cache_read: z.number().nullable(),
  input_tokens: z.number().nullable(),
  cache_create: z.number().nullable(),
})

const KpiRowSchema = z.object({
  session_count: z.number().int(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.iso.datetime().nullable(),
})

const DurationRowSchema = z.object({ duration_ms: z.number() })
const ToolDurationRowSchema = z.object({
  tool_name: z.string(),
  duration_ms: z.number(),
})
const TokenTrendRowSchema = z.object({
  day: z.string(),
  session_count: z.number().int(),
  avg_tokens: z.number().int(),
  max_tokens: z.number().int(),
})
const ToolErrorRowSchema = z.object({
  tool_name: z.string(),
  total_calls: z.number().int(),
  error_count: z.number().int(),
  error_rate: z.number(),
})
const SubagentTypeRowSchema = z.object({
  agent_type: z.string(),
  count: z.number().int(),
  avg_tokens: z.number().int(),
  total_tokens: z.number().int(),
})
const CwdRowSchema = z.object({ cwd: z.string() })

/**
 * All project endpoints. Mounted at `/api/projects` in `index.ts`.
 */
export function projectsRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  // Per-shape handles for the project-page queries. Date filtering uses the
  // standard NULL-guard pair ($cutoff_date / $cutoff_datetime) so a single
  // handle covers every range preset including 'all'. cwd filtering uses
  // `$cwd` (nullable string) plus an `$is_null_cwd` flag (0/1) so the same
  // handle covers both the specific-cwd and `cwd IS NULL` cases without a
  // second prepared statement per query.

  /** Per-cwd-shape filter: NULL flag picks `s.cwd IS NULL`, else matches `s.cwd = $cwd`. */
  const cwdMatchClause = `(($is_null_cwd = 1 AND s.cwd IS NULL) OR ($is_null_cwd = 0 AND s.cwd = $cwd))`
  /** Standard session date filter — NULL-guarded so 'all' collapses to a no-op. */
  const sessionDateClause = `($offset_days IS NULL OR DATE(s.started_at, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime')) AND ($hours_window IS NULL OR s.started_at >= DATETIME('now', '-' || $hours_window || ' hours'))`
  /** Same shape on the bare `sessions` table (no alias). */
  const sessionDateClauseBare = `($offset_days IS NULL OR DATE(started_at, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime')) AND ($hours_window IS NULL OR started_at >= DATETIME('now', '-' || $hours_window || ' hours'))`
  /** Tool-call timestamp filter — same NULL-guard pair on `tc.ts`. */
  const toolCallDateClause = `($offset_days IS NULL OR DATE(tc.ts, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime')) AND ($hours_window IS NULL OR tc.ts >= DATETIME('now', '-' || $hours_window || ' hours'))`

  const cwdParamsSchema = z.object({
    cwd: z.string().nullable(),
    is_null_cwd: z.number().int(),
    offset_days: z.number().int().nullable(),
    hours_window: z.number().int().nullable(),
  })

  function cwdParams(
    cwd: string | null,
    cutoff: RangeCutoff,
  ): z.infer<typeof cwdParamsSchema> {
    return {
      cwd,
      is_null_cwd: cwd === null ? 1 : 0,
      offset_days: cutoff.offsetDays,
      hours_window: cutoff.hoursWindow,
    }
  }

  const dateOnlyParamsSchema = z.object({
    offset_days: z.number().int().nullable(),
    hours_window: z.number().int().nullable(),
  })

  const SortKeyEnum = z.enum(SORT_VALUES)

  const listProjectsByRange = defineQuery({
    db,
    params: dateOnlyParamsSchema.extend({ sort_key: SortKeyEnum }),
    result: ProjectListRowSchema,
    sql: `SELECT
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
      WHERE ${sessionDateClause}
      GROUP BY COALESCE(s.cwd, '(no cwd)')
      ORDER BY
        CASE $sort_key WHEN 'recent' THEN last_active_at END DESC,
        CASE $sort_key WHEN 'tokens' THEN effective_tokens END DESC,
        CASE $sort_key WHEN 'cost' THEN cost_usd END DESC,
        CASE $sort_key WHEN 'errors' THEN error_count END DESC,
        CASE $sort_key WHEN 'sessions' THEN session_count END DESC`,
  })

  const kpisForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: KpiRowSchema,
    sql: `SELECT
        COUNT(*) AS session_count,
        COALESCE(SUM(effective_tokens), 0) AS effective_tokens,
        COALESCE(SUM(cost_usd), 0.0) AS cost_usd,
        COALESCE(SUM(error_count), 0) AS error_count,
        MAX(started_at) AS last_active_at
      FROM sessions s
      WHERE ${cwdMatchClause} AND ${sessionDateClause}`,
  })

  const durationsForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: DurationRowSchema,
    sql: `SELECT tc.duration_ms
      FROM tool_calls tc
      JOIN sessions s ON s.session_id = tc.session_id
      WHERE ${cwdMatchClause} AND tc.duration_ms IS NOT NULL AND ${sessionDateClause}
      ORDER BY tc.duration_ms`,
  })

  const dailyOutcomesForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: DailyOutcomeRowSchema,
    sql: `SELECT
        DATE(started_at, 'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
        SUM(CASE WHEN rate_limit_hit=1 AND error_count=0 THEN 1 ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
        SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS unfinished,
        SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS ok,
        COUNT(*) AS total
      FROM sessions s
      WHERE ${cwdMatchClause} AND ${sessionDateClause}
      GROUP BY date ORDER BY date`,
  })

  const toolAggregatesForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: ToolAggregateRowSchema,
    sql: `SELECT tc.tool_name,
        COUNT(*) AS call_count,
        MAX(tc.duration_ms) AS max_ms,
        SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count
      FROM tool_calls tc
      JOIN sessions s ON s.session_id = tc.session_id
      WHERE ${cwdMatchClause} AND tc.duration_ms IS NOT NULL AND ${toolCallDateClause}
      GROUP BY tc.tool_name
      ORDER BY call_count DESC
      LIMIT 20`,
  })

  const toolDurationsForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: ToolDurationRowSchema,
    sql: `SELECT tc.tool_name, tc.duration_ms
       FROM tool_calls tc
       JOIN sessions s ON s.session_id = tc.session_id
       WHERE ${cwdMatchClause} AND tc.duration_ms IS NOT NULL AND ${toolCallDateClause}
       ORDER BY tc.tool_name, tc.duration_ms`,
  })

  const modelsForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: ModelRowSchema,
    sql: `SELECT
        COALESCE(model, 'unknown') AS model,
        COUNT(*) AS session_count,
        COALESCE(SUM(effective_tokens), 0) AS effective_tokens,
        COALESCE(SUM(cost_usd), 0.0) AS cost_usd
      FROM sessions s
      WHERE ${cwdMatchClause} AND ${sessionDateClause}
      GROUP BY model
      ORDER BY effective_tokens DESC`,
  })

  const cacheDaysForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: CacheDayRowSchema,
    sql: `SELECT
        DATE(started_at, 'localtime') AS date,
        SUM(cache_read_tokens) AS cache_read,
        SUM(input_tokens) AS input_tokens,
        SUM(cache_create_tokens) AS cache_create
      FROM sessions s
      WHERE ${cwdMatchClause} AND ${sessionDateClause}
      GROUP BY date ORDER BY date`,
  })

  const countSessionsForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS n FROM sessions s
          WHERE ${cwdMatchClause} AND ${sessionDateClauseBare.replace(
            /\bstarted_at\b/g,
            's.started_at',
          )}`,
  })

  const ProjectSessionRowSchema = z.object({
    session_id: z.string(),
    source: z.string().nullable(),
    cwd: z.string().nullable(),
    git_branch: z.string().nullable(),
    model: z.string().nullable(),
    started_at: z.iso.datetime().nullable(),
    ended_at: z.iso.datetime().nullable(),
    last_event_ts: z.iso.datetime().nullable(),
    total_tokens: z.number(),
    effective_tokens: z.number(),
    cost_usd: z.number().nullable(),
    error_count: z.number().int(),
    stop_reason: z.string().nullable(),
    title: z.string().nullable(),
  })

  const listSessionsForProject = defineQuery({
    db,
    params: cwdParamsSchema.extend({
      limit: z.number().int(),
      offset: z.number().int(),
    }),
    result: ProjectSessionRowSchema,
    sql: `SELECT session_id, source, cwd, git_branch, model, started_at, ended_at, last_event_ts,
                 total_tokens, effective_tokens, cost_usd, error_count, stop_reason, title
          FROM sessions s
          WHERE ${cwdMatchClause} AND ${sessionDateClause}
          ORDER BY started_at DESC LIMIT $limit OFFSET $offset`,
  })

  const tokenTrendForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: TokenTrendRowSchema,
    sql: `SELECT date(started_at) AS day,
        COUNT(*) AS session_count,
        CAST(AVG(effective_tokens) AS INTEGER) AS avg_tokens,
        CAST(MAX(effective_tokens) AS INTEGER) AS max_tokens
      FROM sessions s
      WHERE ${cwdMatchClause} AND ${sessionDateClause} AND effective_tokens > 0
      GROUP BY day
      ORDER BY day ASC`,
  })

  const toolErrorsForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: ToolErrorRowSchema,
    sql: `SELECT tc.tool_name,
        COUNT(*) AS total_calls,
        SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count,
        CAST(SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS REAL) / COUNT(*) AS error_rate
      FROM tool_calls tc
      JOIN sessions s ON tc.session_id = s.session_id
      WHERE ${cwdMatchClause} AND ${toolCallDateClause}
      GROUP BY tc.tool_name
      HAVING error_count > 0
      ORDER BY error_count DESC
      LIMIT 20`,
  })

  const subagentTypesForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: SubagentTypeRowSchema,
    sql: `SELECT COALESCE(ss.agent_type, 'unnamed') AS agent_type,
        COUNT(*) AS count,
        CAST(AVG(ss.total_tokens) AS INTEGER) AS avg_tokens,
        CAST(SUM(ss.total_tokens) AS INTEGER) AS total_tokens
      FROM subagent_sessions ss
      JOIN sessions s ON ss.parent_session_id = s.session_id
      WHERE ${cwdMatchClause} AND ${sessionDateClause}
      GROUP BY agent_type
      ORDER BY count DESC
      LIMIT 30`,
  })

  // GET /api/projects?range=&sort=
  app.get('/', (context) => {
    const range = parseProjectRange(context.req.query('range'))
    const sortKey = parseSortKey(context.req.query('sort'))
    const cutoff = projectRangeCutoffFor(range)

    const projectRows = listProjectsByRange.all({
      offset_days: cutoff.offsetDays,
      hours_window: cutoff.hoursWindow,
      sort_key: sortKey,
    })

    const projects = projectRows.map((row) => ({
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

    return context.json({ projects })
  })

  // GET /api/projects/:hash?range=
  app.get('/:hash', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const kpis = kpisForProject.one(params) ?? {
      session_count: 0,
      effective_tokens: 0,
      cost_usd: 0,
      error_count: 0,
      last_active_at: null,
    }

    // P95 tool latency across all tool_calls for sessions in this project
    const durations = durationsForProject
      .all(params)
      .map((row) => row.duration_ms)

    const displayCwd = cwd === null ? '(no cwd)' : cwd

    return context.json({
      hash,
      display_cwd: displayCwd,
      raw_cwd: cwd,
      ...kpis,
      p95_tool_ms: percentile(durations, 0.95),
    })
  })

  // GET /api/projects/:hash/timeline?range=
  app.get('/:hash/timeline', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const daily = dailyOutcomesForProject.all(params)

    return context.json({ daily })
  })

  // GET /api/projects/:hash/tools?range=
  app.get('/:hash/tools', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const aggregates = toolAggregatesForProject.all(params)
    const allDurations = toolDurationsForProject.all(params)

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

    return context.json({ tools })
  })

  // GET /api/projects/:hash/models?range=
  app.get('/:hash/models', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const models = modelsForProject.all(params)

    return context.json({ models })
  })

  // GET /api/projects/:hash/cache?range=
  app.get('/:hash/cache', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const rows = cacheDaysForProject.all(params)

    const daily = rows.map((row) => {
      const cacheRead = row.cache_read ?? 0
      const inputTokens = row.input_tokens ?? 0
      const cacheCreate = row.cache_create ?? 0
      const totalBillable = inputTokens + cacheCreate + cacheRead
      const hitRate = totalBillable > 0 ? cacheRead / totalBillable : 0
      return {
        date: row.date,
        hit_rate: hitRate,
        cache_read: cacheRead,
        total_input: totalBillable,
      }
    })

    const overallCacheRead = rows.reduce(
      (sum, row) => sum + (row.cache_read ?? 0),
      0,
    )
    const overallTotal = rows.reduce(
      (sum, row) =>
        sum +
        (row.input_tokens ?? 0) +
        (row.cache_create ?? 0) +
        (row.cache_read ?? 0),
      0,
    )
    const overallHitRate =
      overallTotal > 0 ? overallCacheRead / overallTotal : 0

    return context.json({ daily, overall_hit_rate: overallHitRate })
  })

  // GET /api/projects/:hash/sessions?page=&limit=
  app.get('/:hash/sessions', (context) => {
    const hash = context.req.param('hash')
    const page = Math.max(
      1,
      parseInt(context.req.query('page') ?? '1', 10) || 1,
    )
    const limit = Math.min(
      200,
      Math.max(
        1,
        parseInt(
          context.req.query('limit') ?? String(PROJECT_SESSIONS_LIMIT),
          10,
        ) || PROJECT_SESSIONS_LIMIT,
      ),
    )
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const baseParams = cwdParams(cwd, projectRangeCutoffFor(range))
    const offset = (page - 1) * limit

    const total = countSessionsForProject.one(baseParams)?.n ?? 0
    const sessions = listSessionsForProject.all({
      ...baseParams,
      limit,
      offset,
    })

    return context.json({ total, page, limit, sessions })
  })

  // GET /api/projects/:hash/token-trend?range=
  // Daily avg effective_tokens per session — proxy for session complexity growth.
  // cost_usd is zeroed in this schema version, so tokens are the meaningful signal.
  app.get('/:hash/token-trend', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const daily = tokenTrendForProject.all(params)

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

    return context.json({ daily, overall })
  })

  // GET /api/projects/:hash/tool-errors?range=
  // Tools ranked by error count — separate from /tools which ranks by call volume.
  // Uses HAVING to preserve the full denominator for accurate error_rate.
  app.get('/:hash/tool-errors', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const tools = toolErrorsForProject.all(params)

    return context.json({ tools })
  })

  // GET /api/projects/:hash/subagents?range=
  // Subagent usage breakdown by agent_type, joined via parent_session_id.
  app.get('/:hash/subagents', (context) => {
    const hash = context.req.param('hash')
    const range = parseProjectRange(context.req.query('range'))
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)

    const { cwd } = resolved
    const params = cwdParams(cwd, projectRangeCutoffFor(range))

    const byType = subagentTypesForProject.all(params)

    const totalCount = byType.reduce((sum, row) => sum + row.count, 0)
    const totalTokens = byType.reduce((sum, row) => sum + row.total_tokens, 0)

    return context.json({
      by_type: byType,
      total_count: totalCount,
      total_tokens: totalTokens,
    })
  })

  // ---- Memory endpoints ----
  // Route order is significant: /audit must come before /:filename so Hono
  // doesn't swallow the literal string "audit" as a filename param.

  // GET /api/projects/:hash/memory — list active + backup files
  app.get('/:hash/memory', async (context) => {
    const hash = context.req.param('hash')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const { cwd } = resolved
    const memoryDir = projectMemoryDir(cwd)
    const backupDir = projectMemoryBackupDir(cwd)

    const readDir = async (
      directory: string,
      enabled: boolean,
    ): Promise<
      Array<{
        filename: string
        name: string
        description: string
        type: string
        enabled: boolean
      }>
    > => {
      if (!(await exists(directory))) return []
      const files: string[] = []
      for await (const file of globFiles(directory, '*.md')) {
        if (file !== 'MEMORY.md') files.push(file)
      }
      return Promise.all(
        files.map(async (file) => {
          const content = await readFile(join(directory, file))
          const { name, description, type } = parseMemoryFrontmatter(content)
          return { filename: file, name, description, type, enabled }
        }),
      )
    }

    const [activeItems, backupItems] = await Promise.all([
      readDir(memoryDir, true),
      readDir(backupDir, false),
    ])

    return context.json({ items: [...activeItems, ...backupItems] })
  })

  // GET /api/projects/:hash/memory/audit — diff active files vs MEMORY.md
  app.get('/:hash/memory/audit', async (context) => {
    const hash = context.req.param('hash')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const memoryDir = projectMemoryDir(resolved.cwd)

    if (!(await exists(memoryDir))) {
      return context.json({ missing: [], extra: [], ok: true })
    }

    const activeFiles = new Set<string>()
    for await (const file of globFiles(memoryDir, '*.md')) {
      if (file !== 'MEMORY.md') activeFiles.add(file)
    }

    const indexPath = join(memoryDir, 'MEMORY.md')
    const indexedFiles = new Set<string>()
    if (await exists(indexPath)) {
      const content = await readFile(indexPath)
      for (const match of content.matchAll(/\[.*?\]\(([^)]+\.md)\)/g)) {
        if (match[1]) indexedFiles.add(match[1])
      }
    }

    const missing = [...activeFiles].filter((file) => !indexedFiles.has(file))
    const extra = [...indexedFiles].filter((file) => !activeFiles.has(file))

    return context.json({
      missing,
      extra,
      ok: missing.length === 0 && extra.length === 0,
    })
  })

  // POST /api/projects/:hash/memory/audit/fix — repair MEMORY.md
  app.post('/:hash/memory/audit/fix', async (context) => {
    const hash = context.req.param('hash')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const memoryDir = projectMemoryDir(resolved.cwd)
    await ensureDir(memoryDir)
    await regenerateMemoryIndex(memoryDir)
    return context.json({ ok: true })
  })

  // GET /api/projects/:hash/memory/:filename — single item with body
  app.get('/:hash/memory/:filename', async (context) => {
    const hash = context.req.param('hash')
    const filename = context.req.param('filename')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const { cwd } = resolved
    const memoryDir = projectMemoryDir(cwd)
    const backupDir = projectMemoryBackupDir(cwd)

    // Check active dir first, then backup
    const activePath = safeMemoryPath(memoryDir, filename)
    const backupPath = safeMemoryPath(backupDir, filename)
    if (!(activePath && backupPath))
      return context.json({ error: 'invalid filename' }, 400)

    let content: string
    let enabled: boolean
    if (await exists(activePath)) {
      content = await readFile(activePath)
      enabled = true
    } else if (await exists(backupPath)) {
      content = await readFile(backupPath)
      enabled = false
    } else {
      return context.json({ error: 'memory file not found' }, 404)
    }

    const { name, description, type } = parseMemoryFrontmatter(content)
    const body = parseMemoryBody(content)
    return context.json({ filename, name, description, type, enabled, body })
  })

  // POST /api/projects/:hash/memory — create new memory file
  app.post('/:hash/memory', async (context) => {
    const hash = context.req.param('hash')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const parsed = MemoryCreateBodySchema.safeParse(await context.req.json())
    if (!parsed.success)
      return context.json({ error: parsed.error.message }, 400)
    const { name, description, type, body: bodyText } = parsed.data

    const memoryDir = projectMemoryDir(resolved.cwd)
    await ensureDir(memoryDir)

    const existingFiles: string[] = []
    for await (const file of globFiles(memoryDir, '*.md')) {
      if (file !== 'MEMORY.md') existingFiles.push(file)
    }

    const filename = deriveFilename(name, existingFiles)
    const filePath = join(memoryDir, filename)
    const tmpPath = `${filePath}.tmp`

    const fileContent = serializeMemoryFile({
      name,
      description,
      type,
      body: bodyText,
    })

    await writeFile(tmpPath, fileContent)
    renameFileSync(tmpPath, filePath)
    await regenerateMemoryIndex(memoryDir)

    return context.json({ filename, ok: true }, 201)
  })

  // PATCH /api/projects/:hash/memory/:filename — update a memory file
  app.patch('/:hash/memory/:filename', async (context) => {
    const hash = context.req.param('hash')
    const filename = context.req.param('filename')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const { cwd } = resolved
    const memoryDir = projectMemoryDir(cwd)
    const backupDir = projectMemoryBackupDir(cwd)

    const activePath = safeMemoryPath(memoryDir, filename)
    const backupPath = safeMemoryPath(backupDir, filename)
    if (!(activePath && backupPath))
      return context.json({ error: 'invalid filename' }, 400)

    let filePath: string
    let isActive: boolean
    if (await exists(activePath)) {
      filePath = activePath
      isActive = true
    } else if (await exists(backupPath)) {
      filePath = backupPath
      isActive = false
    } else {
      return context.json({ error: 'memory file not found' }, 404)
    }

    const existing = await readFile(filePath)
    const current = parseMemoryFrontmatter(existing)
    const currentBody = parseMemoryBody(existing)

    const patchParsed = MemoryPatchBodySchema.safeParse(
      await context.req.json(),
    )
    if (!patchParsed.success)
      return context.json({ error: patchParsed.error.message }, 400)
    const patch = patchParsed.data

    const fileContent = serializeMemoryFile({
      name: (patch.name ?? current.name).trim(),
      description: (patch.description ?? current.description).trim(),
      type: (patch.type ?? current.type).trim(),
      body: (patch.body ?? currentBody).trim(),
    })

    const tmpPath = `${filePath}.tmp`
    await writeFile(tmpPath, fileContent)
    renameFileSync(tmpPath, filePath)

    // Only regenerate index when updating an active file (name/description may have changed)
    if (isActive) await regenerateMemoryIndex(memoryDir)

    return context.json({ ok: true })
  })

  // DELETE /api/projects/:hash/memory/:filename — permanently delete
  app.delete('/:hash/memory/:filename', async (context) => {
    const hash = context.req.param('hash')
    const filename = context.req.param('filename')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const { cwd } = resolved
    const memoryDir = projectMemoryDir(cwd)
    const backupDir = projectMemoryBackupDir(cwd)

    const activePath = safeMemoryPath(memoryDir, filename)
    const backupPath = safeMemoryPath(backupDir, filename)
    if (!(activePath && backupPath))
      return context.json({ error: 'invalid filename' }, 400)

    if (await exists(activePath)) {
      await unlink(activePath)
      await regenerateMemoryIndex(memoryDir)
    } else if (await exists(backupPath)) {
      await unlink(backupPath)
    } else {
      return context.json({ error: 'memory file not found' }, 404)
    }

    return context.json({ ok: true })
  })

  // POST /api/projects/:hash/memory/:filename/disable — move active → backup
  app.post('/:hash/memory/:filename/disable', async (context) => {
    const hash = context.req.param('hash')
    const filename = context.req.param('filename')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const { cwd } = resolved
    const memoryDir = projectMemoryDir(cwd)
    const backupDir = projectMemoryBackupDir(cwd)

    const activePath = safeMemoryPath(memoryDir, filename)
    const backupPath = safeMemoryPath(backupDir, filename)
    if (!(activePath && backupPath))
      return context.json({ error: 'invalid filename' }, 400)
    if (!(await exists(activePath)))
      return context.json({ error: 'memory file not found' }, 404)

    await ensureDir(backupDir)
    renameFileSync(activePath, backupPath)
    await regenerateMemoryIndex(memoryDir)

    return context.json({ ok: true })
  })

  // POST /api/projects/:hash/memory/:filename/enable — move backup → active
  app.post('/:hash/memory/:filename/enable', async (context) => {
    const hash = context.req.param('hash')
    const filename = context.req.param('filename')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    const { cwd } = resolved
    const memoryDir = projectMemoryDir(cwd)
    const backupDir = projectMemoryBackupDir(cwd)

    const activePath = safeMemoryPath(memoryDir, filename)
    const backupPath = safeMemoryPath(backupDir, filename)
    if (!(activePath && backupPath))
      return context.json({ error: 'invalid filename' }, 400)
    if (!(await exists(backupPath)))
      return context.json({ error: 'memory file not found in backup' }, 404)

    await ensureDir(memoryDir)
    renameFileSync(backupPath, activePath)
    await regenerateMemoryIndex(memoryDir)

    return context.json({ ok: true })
  })

  return app
}
