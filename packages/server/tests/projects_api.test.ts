import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import {
  ProjectCacheResponseSchema,
  ProjectDetailSchema,
  ProjectListResponseSchema,
  ProjectMemoryAuditSchema,
  ProjectMemoryListResponseSchema,
  ProjectModelsResponseSchema,
  ProjectSessionsResponseSchema,
  ProjectSubagentsResponseSchema,
  ProjectTimelineResponseSchema,
  ProjectTokenTrendResponseSchema,
  ProjectToolErrorsResponseSchema,
  ProjectToolsResponseSchema,
} from '@magpie/core'
import type { OpenAPIHono } from '@hono/zod-openapi'
import { execWrite } from 'zqlite'
import { newMemoryDb } from '../db'
import { projectsRouter } from '../routes/projects'

const PROJECT_CWD = '/repo/test-project'

let db: Database
let app: OpenAPIHono

beforeEach(() => {
  db = newMemoryDb()
  app = projectsRouter(db)
})

async function get(path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`))
}

/** Seed a session in PROJECT_CWD (or null cwd) that falls in the live window. */
function seedSession(
  sessionId: string,
  opts: { cwd?: string | null; errorCount?: number } = {},
): void {
  const now = new Date().toISOString()
  const cwd = opts.cwd === undefined ? PROJECT_CWD : opts.cwd
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO sessions (
         session_id, source, cwd, git_branch, model, started_at, ended_at,
         input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
         total_tokens, effective_tokens, cost_usd, duration_ms, error_count,
         rate_limit_hit, stop_reason, title, synced_at
       ) VALUES (?, 'ide', ?, 'main', 'claude-opus-4-7', ?, ?, 100, 50, 10, 5, 150, 120, 0.5, 1234, ?, 0, 'end_turn', 'A session', ?)`,
    ).run(sessionId, cwd, now, now, opts.errorCount ?? 0, now)
  })
}

function seedToolCall(sessionId: string, toolName: string): void {
  const now = new Date().toISOString()
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
       VALUES (?, ?, ?, ?, 42, NULL)`,
    ).run(sessionId, `tu-${sessionId}-${toolName}`, toolName, now)
  })
}

function seedSubagent(parentSessionId: string, agentId: string): void {
  const now = new Date().toISOString()
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO subagent_sessions (
         agent_id, parent_session_id, parent_tool_use_id, agent_type, description,
         total_tokens, jsonl_path, synced_at
       ) VALUES (?, ?, NULL, 'Explore', 'desc', 500, '/tmp/x.jsonl', ?)`,
    ).run(agentId, parentSessionId, now)
  })
}

/** Hit GET / and return the hash for the project whose display_cwd matches. */
async function hashForCwd(displayCwd: string): Promise<string> {
  const res = await get('/?range=all')
  const body = ProjectListResponseSchema.parse(await res.json())
  const project = body.projects.find(
    (candidate) => candidate.display_cwd === displayCwd,
  )
  if (project === undefined)
    throw new Error(`no project found for cwd ${displayCwd}`)
  return project.hash
}

describe('GET /api/projects — data endpoints', () => {
  beforeEach(() => {
    seedSession('s1')
    seedSession('s2', { errorCount: 1 })
    seedToolCall('s1', 'Bash')
    seedToolCall('s2', 'Edit')
    seedSubagent('s1', 'a1')
  })

  test('GET / returns 200 and parses ProjectListResponseSchema', async () => {
    const res = await get('/?range=all&sort=recent')
    expect(res.status).toBe(200)
    const body = ProjectListResponseSchema.parse(await res.json())
    expect(body.projects.length).toBeGreaterThan(0)
  })

  // Each detail endpoint: 200 + the response body parses against the core
  // contract the route now references via createRoute. This is the guard that
  // would have caught the ProjectSessions narrow-vs-full drift.
  test('detail endpoints return 200 and parse their core schema', async () => {
    const hash = await hashForCwd(PROJECT_CWD)
    const cases: Array<{ path: string; schema: { parse: (v: unknown) => unknown } }> = [
      { path: `/${hash}?range=all`, schema: ProjectDetailSchema },
      { path: `/${hash}/timeline?range=all`, schema: ProjectTimelineResponseSchema },
      { path: `/${hash}/tools?range=all`, schema: ProjectToolsResponseSchema },
      { path: `/${hash}/models?range=all`, schema: ProjectModelsResponseSchema },
      { path: `/${hash}/cache?range=all`, schema: ProjectCacheResponseSchema },
      {
        path: `/${hash}/sessions?range=all`,
        schema: ProjectSessionsResponseSchema,
      },
      {
        path: `/${hash}/token-trend?range=all`,
        schema: ProjectTokenTrendResponseSchema,
      },
      {
        path: `/${hash}/tool-errors?range=all`,
        schema: ProjectToolErrorsResponseSchema,
      },
      {
        path: `/${hash}/subagents?range=all`,
        schema: ProjectSubagentsResponseSchema,
      },
    ]
    for (const { path, schema } of cases) {
      const res = await get(path)
      expect(res.status).toBe(200)
      // Throws if the real server response doesn't match the documented shape.
      schema.parse(await res.json())
    }
  })

  test('memory list + audit return 200 (empty dirs) and parse', async () => {
    const hash = await hashForCwd(PROJECT_CWD)

    const listRes = await get(`/${hash}/memory`)
    expect(listRes.status).toBe(200)
    ProjectMemoryListResponseSchema.parse(await listRes.json())

    const auditRes = await get(`/${hash}/memory/audit`)
    expect(auditRes.status).toBe(200)
    ProjectMemoryAuditSchema.parse(await auditRes.json())
  })

  test('range coerces invalid value to default instead of 400', async () => {
    const res = await get('/?range=not-a-real-range')
    expect(res.status).toBe(200)
  })

  // Regression: a session with NULL started_at has no day bucket — the
  // date-bucketed queries (timeline/cache/token-trend) must exclude it rather
  // than emit a NULL `date`/`day` that violates the row schema and 500s. Only
  // manifests on range=all (bounded ranges already filter NULL starts).
  test('timeline/cache/token-trend tolerate a NULL started_at session', async () => {
    seedSession('s-nullstart', { cwd: PROJECT_CWD })
    execWrite(db, () => {
      db.prepare(
        `UPDATE sessions SET started_at = NULL WHERE session_id = 's-nullstart'`,
      ).run()
    })
    const hash = await hashForCwd(PROJECT_CWD)
    for (const endpointPath of ['/timeline', '/cache', '/token-trend']) {
      const res = await get(`/${hash}${endpointPath}?range=all`)
      expect(res.status).toBe(200)
    }
  })
})

describe('GET /api/projects — error paths', () => {
  beforeEach(() => {
    seedSession('s1')
  })

  test('404 for an unknown project hash', async () => {
    const res = await get('/deadbeef?range=all')
    expect(res.status).toBe(404)
  })

  test('400 for an unsafe memory filename', async () => {
    const hash = await hashForCwd(PROJECT_CWD)
    // Uppercase fails the SAFE_MEMORY_FILENAME_RE (^[a-z0-9]...) → invalid.
    const res = await get(`/${hash}/memory/NotSafe.md`)
    expect(res.status).toBe(400)
  })

  test('404 "memory not available" for a null-cwd project', async () => {
    seedSession('s-null', { cwd: null })
    const hash = await hashForCwd('(no cwd)')
    const res = await get(`/${hash}/memory`)
    expect(res.status).toBe(404)
  })
})
