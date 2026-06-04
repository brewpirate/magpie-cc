import { createHash } from 'node:crypto'
import { join, sep as pathSeparator, resolve } from 'node:path'
import {
  CacheDayRowSchema,
  DailyOutcomeRowSchema,
  DurationRowSchema,
  ErrorSchema,
  KpiRowSchema,
  ModelRowSchema,
  OkSchema,
  ProjectCacheResponseSchema,
  ProjectCwdRowSchema,
  ProjectDetailSchema,
  ProjectListResponseSchema,
  ProjectListRowSchema,
  ProjectMemoryAuditSchema,
  ProjectMemoryDetailSchema,
  ProjectMemoryListResponseSchema,
  ProjectModelsResponseSchema,
  ProjectSessionRowSchema,
  ProjectSessionsResponseSchema,
  ProjectSubagentsResponseSchema,
  ProjectTimelineResponseSchema,
  ProjectTokenTrendResponseSchema,
  ProjectToolErrorsResponseSchema,
  ProjectToolsResponseSchema,
  RangePresetSchema,
  SubagentTypeRowSchema,
  TokenTrendRowSchema,
  ToolAggregateRowSchema,
  ToolDurationRowSchema,
  ToolErrorRowSchema,
} from '@magpie/core'
import {
  ensureDir,
  exists,
  globFiles,
  readFile,
  renameFileSync,
  unlink,
  writeFile,
} from '@magpie/core/fs'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { config } from '../config'
import { type Range, type RangeCutoff, rangeCutoffFor } from '../lib/daybucket'
import { CountRowSchema } from '../lib/queries/common'

// ---- Memory file helpers ----

/** Whitelist for memory filenames — lowercase slug + `.md`. The allowlist (not a denylist of `..`/`/`) is the primary path-traversal guard for memory routes. */
const SAFE_MEMORY_FILENAME_RE = /^[a-z0-9][a-z0-9_-]*\.md$/

/** Encode a cwd into the `-`-separated directory segment Claude Code uses under `~/.claude/projects/`, so we can locate a project's on-disk memory dir from its cwd. */
function encodedCwdPath(cwd: string): string {
  return cwd.replace(/\//g, '-')
}

/** Active-memory directory for a project (`~/.claude/projects/<encoded-cwd>/memory`) — where currently-loaded memory files live. */
function projectMemoryDir(cwd: string): string {
  return join(config.claudeDir, 'projects', encodedCwdPath(cwd), 'memory')
}

/** Backup (disabled) memory directory for a project — where soft-deleted memory files are parked so they stop loading without being lost. */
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

/** Flatten newlines to spaces in a frontmatter field value so a multiline name/description can't break the YAML-ish `key: value` frontmatter format. */
function sanitizeFrontmatterValue(value: string): string {
  return value.replace(/[\r\n]/g, ' ').trim()
}

/**
 * Turn a human memory name into a safe `.md` filename, deduplicating against
 * the files already in the directory by appending `_2`, `_3`, … on collision.
 * Keeps user-chosen names readable as filenames without ever overwriting an
 * existing memory.
 */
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

/**
 * Range presets the Projects page accepts: the standard core {@link Range}
 * union plus `'all'` (no date filter). Structurally the full core RangePreset
 * union; the unbounded `'all'` case flattens to null cutoffs in
 * {@link projectRangeCutoffFor}.
 */
type ProjectRange = Range | 'all'

/** Whitelisted sort keys for the projects list — the `sort` query param is validated against these. */
const SORT_VALUES = ['recent', 'tokens', 'cost', 'errors', 'sessions'] as const

/** Default page size for the per-project sessions list when the caller doesn't pass one. */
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
 * Outcome of {@link resolveCwdByHash}: `found` distinguishes "no project
 * matches this hash" (404) from a genuine null cwd (the `'(no cwd)'` sentinel
 * bucket), which `cwd: null, found: true` represents.
 */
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
    result: ProjectCwdRowSchema,
    sql: 'SELECT DISTINCT cwd FROM sessions WHERE cwd IS NOT NULL',
  })
  const rows = listDistinctNonNullCwds.all({})
  for (const row of rows) {
    if (cwdHash(row.cwd) === hash) return { cwd: row.cwd, found: true }
  }
  return { cwd: null, found: false }
}

/** Discriminated outcome of {@link resolveProjectMemoryDirs}: either the 404 the route should return, or the resolved active + backup memory directories. */
type ProjectMemoryDirs =
  | { ok: false; status: 404; error: string }
  | { ok: true; memoryDir: string; backupDir: string }

/**
 * Resolve a `:hash` project-memory route to its on-disk memory directories, or
 * the 404 the handler should return instead. Every project-memory route opens
 * the same way: resolve the hash to a cwd and reject two cases identically — an
 * unknown hash ("project not found") and the uncategorized null-cwd bucket,
 * which has no on-disk memory directory. Bundling that guard with the
 * active/backup dir derivation lets the handlers share one resolution path — a
 * single `if (!resolved.ok) return …` guard — instead of repeating the same
 * ten-line block per route.
 */
function resolveProjectMemoryDirs(
  db: SqliteAdapter,
  hash: string,
): ProjectMemoryDirs {
  const resolved = resolveCwdByHash(db, hash)
  if (!resolved.found)
    return { ok: false, status: 404, error: 'project not found' }
  if (resolved.cwd === null)
    return {
      ok: false,
      status: 404,
      error: 'memory not available for uncategorized sessions',
    }
  return {
    ok: true,
    memoryDir: projectMemoryDir(resolved.cwd),
    backupDir: projectMemoryBackupDir(resolved.cwd),
  }
}

/** Discriminated outcome of {@link resolveProjectMemoryFile}: either the 400/404 the route should return, or the resolved dirs plus the validated active + backup file paths. */
type ProjectMemoryFile =
  | { ok: false; status: 400 | 404; error: string }
  | {
      ok: true
      memoryDir: string
      backupDir: string
      activePath: string
      backupPath: string
    }

/**
 * Resolve one `:filename` within a `:hash` project to its active/backup paths,
 * or the error the handler should return. Layers the {@link safeMemoryPath}
 * traversal guard on top of {@link resolveProjectMemoryDirs} — the five
 * file-scoped routes (GET / PATCH / DELETE / disable / enable) all run the same
 * three checks before touching disk: project resolves (404), filename stays
 * in-tree (400). Callers branch on active-vs-backup existence themselves, since
 * each route does something different once the paths are known.
 */
function resolveProjectMemoryFile(opts: {
  db: SqliteAdapter
  hash: string
  filename: string
}): ProjectMemoryFile {
  const { db, hash, filename } = opts
  const resolvedDirs = resolveProjectMemoryDirs(db, hash)
  if (!resolvedDirs.ok) return resolvedDirs
  const activePath = safeMemoryPath(resolvedDirs.memoryDir, filename)
  const backupPath = safeMemoryPath(resolvedDirs.backupDir, filename)
  if (!(activePath && backupPath))
    return { ok: false, status: 400, error: 'invalid filename' }
  return {
    ok: true,
    memoryDir: resolvedDirs.memoryDir,
    backupDir: resolvedDirs.backupDir,
    activePath,
    backupPath,
  }
}

// ---- Row schemas (used only within this module) ----

// Query-layer row schemas for this router now live in `@magpie/core`
// (`core/schemas/projects.ts`) and are imported above. The shared
// DurationRowSchema / ToolAggregateRowSchema (also used by
// lib/queries/tool-latency.ts) are consolidated there; the projects-specific
// non-null cwd row is ProjectCwdRowSchema (distinct from the nullable
// SessionCwdRowSchema).

// ---- Route definitions (createRoute) ----
// All response shapes reference the core `ProjectXResponseSchema` so the
// `app.openapi` handler returns below are tsc-checked against the documented
// contract (the dashboard parses against the same schemas via re-export).

/** Path-param shape (`:hash`) for the project-scoped routes — the short cwd hash resolved via {@link resolveCwdByHash}. */
const ProjectHashParam = z.object({ hash: z.string() })
/** Path-param shape (`:hash/:filename`) for the per-memory-file routes (read, patch, delete, enable/disable). */
const ProjectMemoryFileParam = z.object({
  hash: z.string(),
  filename: z.string(),
})

// Range/sort queries use `.default(...).catch(...)` to PRESERVE the prior
// coerce-to-default behavior: the old parseProjectRange/parseSortKey fell back
// to '7d'/'recent' for BOTH a missing param and an unrecognised value, rather
// than returning 400. `.default` covers the missing case (zod-openapi treats a
// bare `.catch` enum as required → 400 on absent), `.catch` covers the
// present-but-invalid case. The full RangePresetSchema is used (NOT
// `.exclude(['all'])` like sessions.ts) because the projects page supports the
// unbounded 'all' preset.
const RangeQuerySchema = z.object({
  range: RangePresetSchema.default('7d').catch('7d'),
})
const ListQuerySchema = z.object({
  range: RangePresetSchema.default('7d').catch('7d'),
  sort: z.enum(SORT_VALUES).default('recent').catch('recent'),
})
// page/limit default-then-catch for the same missing-or-invalid reason; the
// handler still CLAMPS (page >= 1, 1 <= limit <= 200) rather than rejecting
// out-of-range values, so the schema stays permissive — `.min`/`.max` here
// would reject+reset instead of clamp, a behavior change we don't want.
const SessionsQuerySchema = z.object({
  range: RangePresetSchema.default('7d').catch('7d'),
  page: z.coerce.number().int().default(1).catch(1),
  limit: z.coerce
    .number()
    .int()
    .default(PROJECT_SESSIONS_LIMIT)
    .catch(PROJECT_SESSIONS_LIMIT),
})

// `{filename, ok}` is the one-off create response; stays inline per the
// "anonymous inline createRoute body stays local" rule in zod-schemas.md.
const MemoryCreateResultSchema = z.object({
  filename: z.string(),
  ok: z.literal(true),
})

// Response blocks are written inline (not via a helper) on purpose: a helper
// that takes `schema: z.ZodTypeAny` would erase the concrete schema type, and
// `createRoute` needs the literal schema type to infer — and tsc-check — each
// `app.openapi` handler's return. Verbose-but-explicit is the whole point here
// (response config is framework boilerplate, exempt from the DRY rule).
/** Shared 404 response block: the project hash didn't resolve to any cwd. */
const NOT_FOUND_RESPONSE = {
  content: { 'application/json': { schema: ErrorSchema } },
  description: 'Project not found',
} as const
/** Shared 404 response block for memory routes: project absent, or it's the null-cwd bucket which has no memory dir. */
const NO_MEMORY_RESPONSE = {
  content: { 'application/json': { schema: ErrorSchema } },
  description: 'Project not found or has no cwd',
} as const
/** Shared 404 response block: the named memory file exists in neither the active nor backup dir. */
const MEMORY_NOT_FOUND_RESPONSE = {
  content: { 'application/json': { schema: ErrorSchema } },
  description: 'Project or memory file not found',
} as const
/** Shared 400 response block: the filename failed the {@link SAFE_MEMORY_FILENAME_RE} safe-name check. */
const INVALID_FILENAME_RESPONSE = {
  content: { 'application/json': { schema: ErrorSchema } },
  description: 'Invalid filename',
} as const

/** GET /projects — per-cwd rollup (sessions, tokens, cost, errors, last-active, live flag) over the range, sorted by the chosen key, for the Projects panel's list. */
const getProjectsListRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Projects'],
  summary: 'List projects (per-cwd rollup) with range + sort',
  request: { query: ListQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectListResponseSchema } },
      description: 'OK',
    },
  },
})

/** GET /projects/:hash — headline KPIs (session count, tokens, cost, errors, last-active, p95 tool latency) for one project, for the project detail header. 404 if the hash doesn't resolve. */
const getProjectDetailRoute = createRoute({
  method: 'get',
  path: '/{hash}',
  tags: ['Projects'],
  summary: 'Headline KPIs for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectDetailSchema } },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/timeline — daily outcome breakdown for one project, for the project page's timeline chart. 404 if the hash doesn't resolve. */
const getProjectTimelineRoute = createRoute({
  method: 'get',
  path: '/{hash}/timeline',
  tags: ['Projects'],
  summary: 'Daily outcome breakdown for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProjectTimelineResponseSchema },
      },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/tools — per-tool call count / p95 latency / error rate for one project (top 20 by volume), for the project page's tools panel. 404 if the hash doesn't resolve. */
const getProjectToolsRoute = createRoute({
  method: 'get',
  path: '/{hash}/tools',
  tags: ['Projects'],
  summary: 'Per-tool call/p95/error-rate for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectToolsResponseSchema } },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/models — model-usage rollup (sessions, tokens, cost per model) for one project, for the project page's models panel. 404 if the hash doesn't resolve. */
const getProjectModelsRoute = createRoute({
  method: 'get',
  path: '/{hash}/models',
  tags: ['Projects'],
  summary: 'Model-usage rollup for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectModelsResponseSchema } },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/cache — daily cache hit-rate series plus an overall rate for one project, for the project page's cache panel. 404 if the hash doesn't resolve. */
const getProjectCacheRoute = createRoute({
  method: 'get',
  path: '/{hash}/cache',
  tags: ['Projects'],
  summary: 'Daily cache hit-rate + overall for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectCacheResponseSchema } },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/sessions — paginated session list scoped to one project (page/limit clamped, not rejected), for the project page's sessions table. 404 if the hash doesn't resolve. */
const getProjectSessionsRoute = createRoute({
  method: 'get',
  path: '/{hash}/sessions',
  tags: ['Projects'],
  summary: 'Paginated session list scoped to one project',
  request: { params: ProjectHashParam, query: SessionsQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProjectSessionsResponseSchema },
      },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/token-trend — daily avg/max effective-tokens-per-session trend for one project (a proxy for session-complexity growth), for the project page's trend chart. 404 if the hash doesn't resolve. */
const getProjectTokenTrendRoute = createRoute({
  method: 'get',
  path: '/{hash}/token-trend',
  tags: ['Projects'],
  summary: 'Daily avg/max effective-tokens trend for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProjectTokenTrendResponseSchema },
      },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/tool-errors — tools ranked by error count for one project (distinct from /tools, which ranks by volume), for the project page's tool-errors panel. 404 if the hash doesn't resolve. */
const getProjectToolErrorsRoute = createRoute({
  method: 'get',
  path: '/{hash}/tool-errors',
  tags: ['Projects'],
  summary: 'Tools ranked by error count for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProjectToolErrorsResponseSchema },
      },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/subagents — subagent usage broken down by agent_type for one project (count, avg/total tokens), for the project page's subagents panel. 404 if the hash doesn't resolve. */
const getProjectSubagentsRoute = createRoute({
  method: 'get',
  path: '/{hash}/subagents',
  tags: ['Projects'],
  summary: 'Subagent usage breakdown by agent_type for one project',
  request: { params: ProjectHashParam, query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProjectSubagentsResponseSchema },
      },
      description: 'OK',
    },
    404: NOT_FOUND_RESPONSE,
  },
})

/** GET /projects/:hash/memory — lists a project's active and backup (disabled) memory files with their frontmatter, for the Memory panel. 404 for an unknown or null-cwd project. */
const getProjectMemoryRoute = createRoute({
  method: 'get',
  path: '/{hash}/memory',
  tags: ['Projects'],
  summary: 'List active + backup memory files for one project',
  request: { params: ProjectHashParam },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProjectMemoryListResponseSchema },
      },
      description: 'OK',
    },
    404: NO_MEMORY_RESPONSE,
  },
})

/** GET /projects/:hash/memory/audit — diffs the active memory files against the MEMORY.md index, reporting files missing from the index and stale index entries, so the panel can flag drift. 404 for an unknown or null-cwd project. */
const getProjectMemoryAuditRoute = createRoute({
  method: 'get',
  path: '/{hash}/memory/audit',
  tags: ['Projects'],
  summary: 'Diff active memory files vs the MEMORY.md index',
  request: { params: ProjectHashParam },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectMemoryAuditSchema } },
      description: 'OK',
    },
    404: NO_MEMORY_RESPONSE,
  },
})

/** POST /projects/:hash/memory/audit/fix — regenerates MEMORY.md from the active files to repair the drift the audit reported. 404 for an unknown or null-cwd project. */
const postProjectMemoryAuditFixRoute = createRoute({
  method: 'post',
  path: '/{hash}/memory/audit/fix',
  tags: ['Projects'],
  summary: 'Regenerate MEMORY.md to repair the index',
  request: { params: ProjectHashParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: NO_MEMORY_RESPONSE,
  },
})

/** GET /projects/:hash/memory/:filename — one memory file's frontmatter + body (checking active dir then backup), for the Memory panel's file viewer/editor. 400 on a bad filename, 404 if absent. */
const getProjectMemoryFileRoute = createRoute({
  method: 'get',
  path: '/{hash}/memory/{filename}',
  tags: ['Projects'],
  summary: 'Single memory file with body (active or backup)',
  request: { params: ProjectMemoryFileParam },
  responses: {
    200: {
      content: { 'application/json': { schema: ProjectMemoryDetailSchema } },
      description: 'OK',
    },
    400: INVALID_FILENAME_RESPONSE,
    404: MEMORY_NOT_FOUND_RESPONSE,
  },
})

/** POST /projects/:hash/memory — creates a new active memory file from the posted frontmatter + body (filename derived + deduped) and regenerates the index. Returns the chosen filename. 404 for an unknown or null-cwd project. */
const postProjectMemoryRoute = createRoute({
  method: 'post',
  path: '/{hash}/memory',
  tags: ['Projects'],
  summary: 'Create a new memory file',
  request: {
    params: ProjectHashParam,
    body: {
      content: { 'application/json': { schema: MemoryCreateBodySchema } },
    },
  },
  responses: {
    201: {
      content: { 'application/json': { schema: MemoryCreateResultSchema } },
      description: 'Created',
    },
    404: NO_MEMORY_RESPONSE,
  },
})

/**
 * PATCH /projects/:hash/memory/:filename — updates frontmatter and/or body of an
 * existing memory file (active or backup); unset fields are left unchanged. Only
 * active-file edits trigger an index regen since name/description may have moved.
 * 400 on a bad filename, 404 if the file is absent.
 */
const patchProjectMemoryFileRoute = createRoute({
  method: 'patch',
  path: '/{hash}/memory/{filename}',
  tags: ['Projects'],
  summary: 'Update a memory file (active or backup)',
  request: {
    params: ProjectMemoryFileParam,
    body: {
      content: { 'application/json': { schema: MemoryPatchBodySchema } },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: INVALID_FILENAME_RESPONSE,
    404: MEMORY_NOT_FOUND_RESPONSE,
  },
})

/**
 * DELETE /projects/:hash/memory/:filename — permanently removes a memory file
 * (active or backup) and regenerates the index when an active file was removed.
 * Distinct from disable, which is reversible; this is the irreversible delete.
 * 400 on a bad filename, 404 if the file is absent.
 */
const deleteProjectMemoryFileRoute = createRoute({
  method: 'delete',
  path: '/{hash}/memory/{filename}',
  tags: ['Projects'],
  summary: 'Permanently delete a memory file',
  request: { params: ProjectMemoryFileParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: INVALID_FILENAME_RESPONSE,
    404: MEMORY_NOT_FOUND_RESPONSE,
  },
})

/**
 * POST /projects/:hash/memory/:filename/disable — soft-deletes a memory file by
 * moving it from the active dir into the backup dir and regenerating the index,
 * so it stops loading without losing its content. Backs the panel's disable toggle.
 * 400 on a bad filename, 404 if the active file is absent.
 */
const postProjectMemoryDisableRoute = createRoute({
  method: 'post',
  path: '/{hash}/memory/{filename}/disable',
  tags: ['Projects'],
  summary: 'Disable a memory file (move active → backup)',
  request: { params: ProjectMemoryFileParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: INVALID_FILENAME_RESPONSE,
    404: MEMORY_NOT_FOUND_RESPONSE,
  },
})

/**
 * POST /projects/:hash/memory/:filename/enable — re-activates a disabled memory
 * file by moving it from the backup dir back into the active dir; 404 if it
 * isn't present in backup. Used by the Memory panel's enable toggle.
 */
const postProjectMemoryEnableRoute = createRoute({
  method: 'post',
  path: '/{hash}/memory/{filename}/enable',
  tags: ['Projects'],
  summary: 'Enable a memory file (move backup → active)',
  request: { params: ProjectMemoryFileParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: INVALID_FILENAME_RESPONSE,
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Project or memory file not found in backup',
    },
  },
})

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
  /** Tool-call timestamp filter — same NULL-guard pair on `tc.timestamp`. */
  const toolCallDateClause = `($offset_days IS NULL OR DATE(tc.timestamp, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime')) AND ($hours_window IS NULL OR tc.timestamp >= DATETIME('now', '-' || $hours_window || ' hours'))`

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

  /**
   * Resolved project window: the cwd a `:hash` maps to plus the SQL filter
   * params ({@link cwdParams}) for the requested range preset. `found: false`
   * is the only error case these range-scoped read routes have, so it carries
   * no error string — the caller turns it into the shared
   * `{ error: 'project not found' }` 404.
   */
  type ProjectWindow =
    | {
        found: true
        cwd: string | null
        displayCwd: string
        params: z.infer<typeof cwdParamsSchema>
      }
    | { found: false }

  /**
   * Resolve a `:hash` + `range` query into the cwd and query params every
   * range-scoped project route needs. Replaces the four-line preamble that was
   * copy-pasted into eight handlers: {@link resolveCwdByHash} + the
   * not-found guard + {@link cwdParams} over {@link projectRangeCutoffFor}.
   * Returns plain data (not a `context.json` response) so each handler keeps
   * its own typed 404 and the per-route success shape Hono checks.
   *
   * @param opts.hash - The short cwd hash from the `:hash` path param.
   * @param opts.range - The validated range preset from the `range` query param.
   */
  function resolveProjectWindow(opts: {
    hash: string
    range: ProjectRange
  }): ProjectWindow {
    const { hash, range } = opts
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found) return { found: false }
    const { cwd } = resolved
    // The detail route surfaces the '(no cwd)' sentinel as the display string;
    // precomputing it here keeps that derivation out of the handler too.
    const displayCwd = cwd === null ? '(no cwd)' : cwd
    return {
      found: true,
      cwd,
      displayCwd,
      params: cwdParams(cwd, projectRangeCutoffFor(range)),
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
      -- started_at IS NOT NULL: a NULL start has no day bucket, and
      -- DATE(NULL) would yield a NULL date that violates the row schema's
      -- non-null date column (the range filter already excludes these for bounded
      -- presets; this guard also covers the unbounded 'all' case).
      WHERE ${cwdMatchClause} AND ${sessionDateClause} AND s.started_at IS NOT NULL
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
      -- started_at IS NOT NULL: see dailyOutcomesForProject — DATE(NULL) would
      -- produce a NULL date that violates CacheDayRowSchema on 'all'.
      WHERE ${cwdMatchClause} AND ${sessionDateClause} AND s.started_at IS NOT NULL
      GROUP BY date ORDER BY date`,
  })

  const countSessionsForProject = defineQuery({
    db,
    params: cwdParamsSchema,
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS count FROM sessions s
          WHERE ${cwdMatchClause} AND ${sessionDateClauseBare.replace(
            /\bstarted_at\b/g,
            's.started_at',
          )}`,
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
      -- started_at IS NOT NULL: see dailyOutcomesForProject — date(NULL) would
      -- produce a NULL day that violates TokenTrendRowSchema on 'all'.
      WHERE ${cwdMatchClause} AND ${sessionDateClause} AND effective_tokens > 0 AND started_at IS NOT NULL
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
  app.openapi(getProjectsListRoute, (context) => {
    const { range, sort: sortKey } = context.req.valid('query')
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

    return context.json({ projects }, 200)
  })

  // GET /api/projects/:hash?range=
  app.openapi(getProjectDetailRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { cwd, displayCwd, params } = projectWindow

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

    return context.json(
      {
        hash,
        display_cwd: displayCwd,
        raw_cwd: cwd,
        ...kpis,
        p95_tool_ms: percentile(durations, 0.95),
      },
      200,
    )
  })

  // GET /api/projects/:hash/timeline?range=
  app.openapi(getProjectTimelineRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

    const daily = dailyOutcomesForProject.all(params)

    return context.json({ daily }, 200)
  })

  // GET /api/projects/:hash/tools?range=
  app.openapi(getProjectToolsRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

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

    return context.json({ tools }, 200)
  })

  // GET /api/projects/:hash/models?range=
  app.openapi(getProjectModelsRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

    const models = modelsForProject.all(params)

    return context.json({ models }, 200)
  })

  // GET /api/projects/:hash/cache?range=
  app.openapi(getProjectCacheRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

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

    return context.json({ daily, overall_hit_rate: overallHitRate }, 200)
  })

  // GET /api/projects/:hash/sessions?page=&limit=
  app.openapi(getProjectSessionsRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range, page: rawPage, limit: rawLimit } = context.req.valid('query')
    // Clamp rather than reject: page >= 1, 1 <= limit <= 200. The query schema
    // coerces with a default fallback (see SessionsQuerySchema) and the bounds
    // are enforced here so out-of-range values are clamped, not 400'd.
    const page = Math.max(1, rawPage)
    const limit = Math.min(200, Math.max(1, rawLimit))
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const baseParams = projectWindow.params
    const offset = (page - 1) * limit

    const total = countSessionsForProject.one(baseParams)?.count ?? 0
    const sessions = listSessionsForProject.all({
      ...baseParams,
      limit,
      offset,
    })

    return context.json({ total, page, limit, sessions }, 200)
  })

  // GET /api/projects/:hash/token-trend?range=
  // Daily avg effective_tokens per session — proxy for session complexity growth.
  // cost_usd is zeroed in this schema version, so tokens are the meaningful signal.
  app.openapi(getProjectTokenTrendRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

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

    return context.json({ daily, overall }, 200)
  })

  // GET /api/projects/:hash/tool-errors?range=
  // Tools ranked by error count — separate from /tools which ranks by call volume.
  // Uses HAVING to preserve the full denominator for accurate error_rate.
  app.openapi(getProjectToolErrorsRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

    const tools = toolErrorsForProject.all(params)

    return context.json({ tools }, 200)
  })

  // GET /api/projects/:hash/subagents?range=
  // Subagent usage breakdown by agent_type, joined via parent_session_id.
  app.openapi(getProjectSubagentsRoute, (context) => {
    const { hash } = context.req.valid('param')
    const { range } = context.req.valid('query')
    const projectWindow = resolveProjectWindow({ hash, range })
    if (!projectWindow.found)
      return context.json({ error: 'project not found' }, 404)
    const { params } = projectWindow

    const byType = subagentTypesForProject.all(params)

    const totalCount = byType.reduce((sum, row) => sum + row.count, 0)
    const totalTokens = byType.reduce((sum, row) => sum + row.total_tokens, 0)

    return context.json(
      {
        by_type: byType,
        total_count: totalCount,
        total_tokens: totalTokens,
      },
      200,
    )
  })

  // ---- Memory endpoints ----
  // Route order is significant: /audit must come before /:filename so Hono
  // doesn't swallow the literal string "audit" as a filename param.

  // GET /api/projects/:hash/memory — list active + backup files
  app.openapi(getProjectMemoryRoute, async (context) => {
    const { hash } = context.req.valid('param')
    const resolved = resolveProjectMemoryDirs(db, hash)
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)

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
      readDir(resolved.memoryDir, true),
      readDir(resolved.backupDir, false),
    ])

    return context.json({ items: [...activeItems, ...backupItems] }, 200)
  })

  // GET /api/projects/:hash/memory/audit — diff active files vs MEMORY.md
  app.openapi(getProjectMemoryAuditRoute, async (context) => {
    const { hash } = context.req.valid('param')
    const resolved = resolveProjectMemoryDirs(db, hash)
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)

    if (!(await exists(resolved.memoryDir))) {
      return context.json({ missing: [], extra: [], ok: true }, 200)
    }

    const activeFiles = new Set<string>()
    for await (const file of globFiles(resolved.memoryDir, '*.md')) {
      if (file !== 'MEMORY.md') activeFiles.add(file)
    }

    const indexPath = join(resolved.memoryDir, 'MEMORY.md')
    const indexedFiles = new Set<string>()
    if (await exists(indexPath)) {
      const content = await readFile(indexPath)
      for (const match of content.matchAll(/\[.*?\]\(([^)]+\.md)\)/g)) {
        if (match[1]) indexedFiles.add(match[1])
      }
    }

    const missing = [...activeFiles].filter((file) => !indexedFiles.has(file))
    const extra = [...indexedFiles].filter((file) => !activeFiles.has(file))

    return context.json(
      {
        missing,
        extra,
        ok: missing.length === 0 && extra.length === 0,
      },
      200,
    )
  })

  // POST /api/projects/:hash/memory/audit/fix — repair MEMORY.md
  app.openapi(postProjectMemoryAuditFixRoute, async (context) => {
    const { hash } = context.req.valid('param')
    const resolved = resolveProjectMemoryDirs(db, hash)
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)
    await ensureDir(resolved.memoryDir)
    await regenerateMemoryIndex(resolved.memoryDir)
    return context.json({ ok: true as const }, 200)
  })

  // GET /api/projects/:hash/memory/:filename — single item with body
  app.openapi(getProjectMemoryFileRoute, async (context) => {
    const { hash, filename } = context.req.valid('param')
    const resolved = resolveProjectMemoryFile({ db, hash, filename })
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)

    // Check active dir first, then backup
    let content: string
    let enabled: boolean
    if (await exists(resolved.activePath)) {
      content = await readFile(resolved.activePath)
      enabled = true
    } else if (await exists(resolved.backupPath)) {
      content = await readFile(resolved.backupPath)
      enabled = false
    } else {
      return context.json({ error: 'memory file not found' }, 404)
    }

    const { name, description, type } = parseMemoryFrontmatter(content)
    const body = parseMemoryBody(content)
    return context.json(
      { filename, name, description, type, enabled, body },
      200,
    )
  })

  // POST /api/projects/:hash/memory — create new memory file
  app.openapi(postProjectMemoryRoute, async (context) => {
    const { hash } = context.req.valid('param')
    const resolved = resolveCwdByHash(db, hash)
    if (!resolved.found)
      return context.json({ error: 'project not found' }, 404)
    if (resolved.cwd === null)
      return context.json(
        { error: 'memory not available for uncategorized sessions' },
        404,
      )

    // Body validated by createRoute (MemoryCreateBodySchema); `.default()`
    // fields are applied, so this matches the prior safeParse(...).data.
    const {
      name,
      description,
      type,
      body: bodyText,
    } = context.req.valid('json')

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

    return context.json({ filename, ok: true as const }, 201)
  })

  // PATCH /api/projects/:hash/memory/:filename — update a memory file
  app.openapi(patchProjectMemoryFileRoute, async (context) => {
    const { hash, filename } = context.req.valid('param')
    const resolved = resolveProjectMemoryFile({ db, hash, filename })
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)

    let filePath: string
    let isActive: boolean
    if (await exists(resolved.activePath)) {
      filePath = resolved.activePath
      isActive = true
    } else if (await exists(resolved.backupPath)) {
      filePath = resolved.backupPath
      isActive = false
    } else {
      return context.json({ error: 'memory file not found' }, 404)
    }

    const existing = await readFile(filePath)
    const current = parseMemoryFrontmatter(existing)
    const currentBody = parseMemoryBody(existing)

    // Body validated by createRoute (MemoryPatchBodySchema).
    const patch = context.req.valid('json')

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
    if (isActive) await regenerateMemoryIndex(resolved.memoryDir)

    return context.json({ ok: true as const }, 200)
  })

  // DELETE /api/projects/:hash/memory/:filename — permanently delete
  app.openapi(deleteProjectMemoryFileRoute, async (context) => {
    const { hash, filename } = context.req.valid('param')
    const resolved = resolveProjectMemoryFile({ db, hash, filename })
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)

    if (await exists(resolved.activePath)) {
      await unlink(resolved.activePath)
      await regenerateMemoryIndex(resolved.memoryDir)
    } else if (await exists(resolved.backupPath)) {
      await unlink(resolved.backupPath)
    } else {
      return context.json({ error: 'memory file not found' }, 404)
    }

    return context.json({ ok: true as const }, 200)
  })

  // POST /api/projects/:hash/memory/:filename/disable — move active → backup
  app.openapi(postProjectMemoryDisableRoute, async (context) => {
    const { hash, filename } = context.req.valid('param')
    const resolved = resolveProjectMemoryFile({ db, hash, filename })
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)
    if (!(await exists(resolved.activePath)))
      return context.json({ error: 'memory file not found' }, 404)

    await ensureDir(resolved.backupDir)
    renameFileSync(resolved.activePath, resolved.backupPath)
    await regenerateMemoryIndex(resolved.memoryDir)

    return context.json({ ok: true as const }, 200)
  })

  // POST /api/projects/:hash/memory/:filename/enable — move backup → active
  app.openapi(postProjectMemoryEnableRoute, async (context) => {
    const { hash, filename } = context.req.valid('param')
    const resolved = resolveProjectMemoryFile({ db, hash, filename })
    if (!resolved.ok)
      return context.json({ error: resolved.error }, resolved.status)
    if (!(await exists(resolved.backupPath)))
      return context.json({ error: 'memory file not found in backup' }, 404)

    await ensureDir(resolved.memoryDir)
    renameFileSync(resolved.backupPath, resolved.activePath)
    await regenerateMemoryIndex(resolved.memoryDir)

    return context.json({ ok: true as const }, 200)
  })

  return app
}
