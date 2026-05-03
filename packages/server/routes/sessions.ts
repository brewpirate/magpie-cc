import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { streamSSE } from 'hono/streaming'
import { injectMessage } from '../lib/dispatcher'
import { getLiveSessionState, getLiveSessions } from '../lib/live_sessions'
import {
  ErrorSchema,
  LiveSessionSchema,
  SessionSchema,
  SubagentSchema,
  ToolCallSchema,
} from '@helios/core'
import { readSession, readSubagent } from '../lib/session_reader'
import { syncSessions } from '../lib/sync_sessions'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// agent_id is the hex part of the JSONL filename (`agent-<hex>.jsonl`) — the
// `agent-` prefix is stripped at ingest in sync_subagents.ts, so the regex
// matches the bare hex.
const AGENT_ID_RE = /^[0-9a-f]{1,64}$/i

const RangeQ = z.object({
  range: z.enum(['today', '7d', '30d']).optional().default('7d'),
})

const getSessions = createRoute({
  method: 'get',
  path: '/',
  tags: ['Sessions'],
  summary: 'Paginated session list',
  request: {
    query: z.object({
      page: z.coerce.number().min(1).optional().default(1),
      limit: z.coerce.number().min(1).max(200).optional().default(50),
      range: z.enum(['today', '7d', '30d']).optional().default('30d'),
      source: z.string().optional(),
      model: z.string().optional(),
      has_errors: z.enum(['true', 'false']).optional(),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            total: z.number(),
            page: z.number(),
            limit: z.number(),
            sessions: z.array(SessionSchema),
          }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

const getLive = createRoute({
  method: 'get',
  path: '/live',
  tags: ['Sessions'],
  summary: 'Sessions active in last 5 minutes',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ sessions: z.array(LiveSessionSchema) }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

const getLiveState = createRoute({
  method: 'get',
  path: '/live/{sid}/state',
  tags: ['Sessions'],
  summary: 'Current live session state',
  request: { params: z.object({ sid: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            state: z.string().nullable(),
            current_tool: z.string().nullable(),
            updated_at: z.string(),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid UUID',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const getOutcomes = createRoute({
  method: 'get',
  path: '/outcomes',
  tags: ['Sessions'],
  summary: 'Session outcome breakdown by day',
  request: { query: RangeQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            daily: z.array(
              z.object({
                date: z.string(),
                errored: z.number(),
                rate_limited: z.number(),
                truncated: z.number(),
                unfinished: z.number(),
                ok: z.number(),
                total: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getByProject = createRoute({
  method: 'get',
  path: '/by-project',
  tags: ['Sessions'],
  summary: 'Sessions grouped by project (cwd)',
  request: { query: RangeQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            projects: z.array(
              z.object({
                cwd: z.string(),
                session_count: z.number(),
                effective_tokens: z.number().nullable(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getProjectList = createRoute({
  method: 'get',
  path: '/projects/list',
  tags: ['Sessions'],
  summary: 'All distinct project cwds sorted by recent activity',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            projects: z.array(
              z.object({
                cwd: z.string(),
                session_count: z.number(),
                last_active: z.string().nullable(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getSessionDetail = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Sessions'],
  summary: 'Session detail with tool timeline',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session: z.record(z.string(), z.unknown()),
            tools: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid UUID',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const getSessionSubagents = createRoute({
  method: 'get',
  path: '/{id}/subagents',
  tags: ['Sessions'],
  summary: 'Subagent (Task tool) sessions spawned by this session',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            subagents: z.array(SubagentSchema),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

const getSubagentConversation = createRoute({
  method: 'get',
  path: '/{id}/subagents/{agent_id}/conversation',
  tags: ['Sessions'],
  summary: "Subagent's full event stream, on-demand from its JSONL",
  request: {
    params: z.object({ id: z.string(), agent_id: z.string() }),
    query: z.object({
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
      limit: z.coerce.number().int().min(1).max(5000).optional().default(2000),
      offset: z.coerce.number().int().min(0).optional().default(0),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            agent_id: z.string(),
            parent_session_id: z.string(),
            cwd: z.string().nullable(),
            total: z.number(),
            events: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Subagent not found',
    },
  },
})

const getSessionConversation = createRoute({
  method: 'get',
  path: '/{id}/conversation',
  tags: ['Sessions'],
  summary: 'Full event stream for a session, on-demand from JSONL',
  request: {
    params: z.object({ id: z.string() }),
    query: z.object({
      from: z
        .string()
        .datetime()
        .optional()
        .describe('ISO timestamp lower bound (inclusive)'),
      to: z
        .string()
        .datetime()
        .optional()
        .describe('ISO timestamp upper bound (inclusive)'),
      limit: z.coerce.number().int().min(1).max(5000).optional().default(2000),
      offset: z.coerce.number().int().min(0).optional().default(0),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            cwd: z.string().nullable(),
            total: z.number(),
            events: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session JSONL not found',
    },
  },
})

const TimelineEventSchema = z.object({
  timestamp_ms: z.number(),
  tool_use_id: z.string(),
  tool_name: z.string(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})

// The timeline endpoint only needs a handful of subagent fields; .pick() keeps
// the schema in sync with SubagentSchema while limiting validation cost.
const SubagentSummarySchema = SubagentSchema.pick({
  agent_id: true,
  parent_tool_use_id: true,
  agent_type: true,
  description: true,
  total_tokens: true,
})

const getSessionTimeline = createRoute({
  method: 'get',
  path: '/{id}/timeline',
  tags: ['Sessions'],
  summary:
    'Multi-lane timeline: main thread + agent lanes + skill / error markers',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            started_ms: z.number(),
            ended_ms: z.number().nullable(),
            duration_ms: z.number(),
            main_lane: z.array(TimelineEventSchema),
            agent_lanes: z.array(
              z.object({
                tool_use_id: z.string(),
                label: z.string(),
                agent_type: z.string().nullable(),
                agent_id: z.string().nullable(),
                started_ms: z.number(),
                ended_ms: z.number(),
                token_cost: z.number().nullable(),
              }),
            ),
            skill_markers: z.array(
              z.object({
                timestamp_ms: z.number(),
                // null when the upstream ingest didn't capture the skill's
                // input.name (current state for tool_calls rows). UI renders
                // a generic "Skill" rather than a placeholder.
                skill_name: z.string().nullable(),
                tool_use_id: z.string(),
              }),
            ),
            error_markers: z.array(
              z.object({
                timestamp_ms: z.number(),
                tool_name: z.string(),
                message: z.string(),
                tool_use_id: z.string(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session not found',
    },
    422: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session has no usable start timestamp',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const postLiveMessage = createRoute({
  method: 'post',
  path: '/live/{sid}/message',
  tags: ['Sessions'],
  summary: 'Inject follow-up text into a running stream-mode session',
  request: {
    params: z.object({ sid: z.string() }),
    body: {
      content: {
        'application/json': { schema: z.object({ text: z.string().min(1) }) },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ ok: z.boolean() }) },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Bad request',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'No running task for session',
    },
  },
})

const postSync = createRoute({
  method: 'post',
  path: '/sync',
  tags: ['Sessions'],
  summary: 'Trigger manual JSONL sync',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ started: z.boolean() }) },
      },
      description: 'OK',
    },
  },
})

export function sessionsRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(getSessions, (c) => {
    const { page, limit, range, source, model, has_errors } =
      c.req.valid('query')
    const offset = (page - 1) * limit

    let where = 'WHERE 1=1'
    const args: (string | number | boolean | null)[] = []
    if (range === 'today') {
      where += " AND DATE(started_at,'localtime')=DATE('now','localtime')"
    } else if (range === '7d') {
      where +=
        " AND DATE(started_at,'localtime')>=DATE('now','-6 days','localtime')"
    } else {
      where +=
        " AND DATE(started_at,'localtime')>=DATE('now','-29 days','localtime')"
    }
    if (source) {
      where += ' AND source=?'
      args.push(source)
    }
    if (model) {
      where += ' AND model=?'
      args.push(model)
    }
    if (has_errors === 'true') {
      where += ' AND error_count > 0'
    }

    const total = (
      db
        .prepare(`SELECT COUNT(*) AS n FROM sessions ${where}`)
        .get(...args) as { n: number }
    ).n
    let sessions: z.infer<typeof SessionSchema>[]
    try {
      sessions = z.array(SessionSchema).parse(
        db
          .prepare(`
        SELECT session_id, source, cwd, git_branch, model, started_at, ended_at,
               total_tokens, effective_tokens, cost_usd, error_count, stop_reason, title
        FROM sessions ${where} ORDER BY started_at DESC LIMIT ? OFFSET ?
      `)
          .all(...args, limit, offset),
      )
    } catch (err) {
      return c.json(
        {
          error: `sessions row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }

    return c.json({ total, page, limit, sessions }, 200)
  })

  app.openapi(getLive, (c) => {
    let sessions: z.infer<typeof LiveSessionSchema>[]
    try {
      sessions = z.array(LiveSessionSchema).parse(getLiveSessions(db))
    } catch (err) {
      return c.json(
        {
          error: `live sessions row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }
    return c.json({ sessions }, 200)
  })

  app.openapi(getLiveState, (c) => {
    const { sid } = c.req.valid('param')
    if (!UUID_RE.test(sid)) return c.json({ error: 'invalid session id' }, 400)
    const state = getLiveSessionState(db, sid)
    if (!state) return c.json({ error: 'not found' }, 404)
    return c.json(
      state as {
        session_id: string
        state: string | null
        current_tool: string | null
        updated_at: string
      },
      200,
    )
  })

  // SSE — not compatible with openapi() handler signature; registered as plain get
  app.get('/live/:sid/stream', (c) => {
    const sid = c.req.param('sid')
    if (!UUID_RE.test(sid)) return c.json({ error: 'invalid session id' }, 400)
    return streamSSE(c, async (stream) => {
      const deadline = Date.now() + 5 * 60 * 1000
      let lastUpdatedAt: string | null = null
      while (Date.now() < deadline) {
        const state = getLiveSessionState(db, sid)
        if (state && state.updated_at !== lastUpdatedAt) {
          lastUpdatedAt = state.updated_at
          await stream.writeSSE({ data: JSON.stringify(state) })
        }
        await stream.sleep(2000)
      }
    })
  })

  // SSE conversation stream — emits new JSONL events as they land. Client passes
  // `?since_index=N` (the count it already has) so we only push deltas. Closes
  // after 5 min of quiet (session is idle) or 30 min total — client can reopen.
  app.get('/:id/conversation/stream', (c) => {
    const id = c.req.param('id')
    const since = Math.max(
      0,
      parseInt(c.req.query('since_index') ?? '0', 10) || 0,
    )

    return streamSSE(c, async (stream) => {
      let lastSent = since
      const startedAt = Date.now()
      const HARD_LIMIT_MS = 30 * 60 * 1000
      const QUIET_LIMIT_MS = 5 * 60 * 1000
      let lastDeliveredAt = Date.now()

      // Tell client we're connected and where we're starting from
      await stream.writeSSE({
        event: 'ready',
        data: JSON.stringify({ since_index: lastSent }),
      })

      while (Date.now() - startedAt < HARD_LIMIT_MS) {
        const result = readSession(db, id, { offset: lastSent, limit: 500 })
        if (!result) {
          await stream.writeSSE({ event: 'error', data: 'session not found' })
          break
        }
        if (result.events.length > 0) {
          for (const ev of result.events) {
            await stream.writeSSE({ event: 'event', data: JSON.stringify(ev) })
          }
          lastSent += result.events.length
          lastDeliveredAt = Date.now()
        } else if (Date.now() - lastDeliveredAt > QUIET_LIMIT_MS) {
          // Session has been silent — close so we don't burn resources on idle tail
          await stream.writeSSE({
            event: 'idle',
            data: 'no new events for 5 minutes',
          })
          break
        }
        await stream.sleep(1000)
      }
      await stream.writeSSE({ event: 'end', data: 'stream-closed' })
    })
  })

  app.openapi(getOutcomes, (c) => {
    const { range } = c.req.valid('query')
    let dayFilter: string
    if (range === 'today')
      dayFilter = "DATE(started_at,'localtime') = DATE('now','localtime')"
    else if (range === '7d')
      dayFilter =
        "DATE(started_at,'localtime') >= DATE('now','-6 days','localtime')"
    else
      dayFilter =
        "DATE(started_at,'localtime') >= DATE('now','-29 days','localtime')"

    const daily = db
      .prepare(`
      SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
        SUM(CASE WHEN rate_limit_hit=1 AND error_count=0 THEN 1 ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
        SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS unfinished,
        SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS ok,
        COUNT(*) AS total
      FROM sessions WHERE ${dayFilter}
      GROUP BY date ORDER BY date
    `)
      .all() as {
      date: string
      errored: number
      rate_limited: number
      truncated: number
      unfinished: number
      ok: number
      total: number
    }[]

    return c.json({ daily }, 200)
  })

  app.openapi(getProjectList, (c) => {
    const projects = db
      .prepare(`
      SELECT cwd,
             COUNT(*) AS session_count,
             MAX(started_at) AS last_active
      FROM sessions
      WHERE cwd IS NOT NULL AND TRIM(cwd) != ''
      GROUP BY cwd
      ORDER BY last_active DESC
    `)
      .all() as {
      cwd: string
      session_count: number
      last_active: string | null
    }[]
    return c.json({ projects }, 200)
  })

  app.openapi(getByProject, (c) => {
    const { range } = c.req.valid('query')
    let dayFilter: string
    if (range === 'today')
      dayFilter = "DATE(started_at,'localtime') = DATE('now','localtime')"
    else if (range === '7d')
      dayFilter =
        "DATE(started_at,'localtime') >= DATE('now','-6 days','localtime')"
    else
      dayFilter =
        "DATE(started_at,'localtime') >= DATE('now','-29 days','localtime')"

    const projects = db
      .prepare(`
      SELECT cwd, COUNT(*) AS session_count, SUM(effective_tokens) AS effective_tokens
      FROM sessions WHERE cwd IS NOT NULL AND ${dayFilter}
      GROUP BY cwd ORDER BY effective_tokens DESC LIMIT 20
    `)
      .all() as {
      cwd: string
      session_count: number
      effective_tokens: number | null
    }[]

    return c.json({ projects }, 200)
  })

  app.openapi(getSessionDetail, (c) => {
    const { id } = c.req.valid('param')
    if (!UUID_RE.test(id)) return c.json({ error: 'invalid session id' }, 400)
    const session = db
      .prepare('SELECT * FROM sessions WHERE session_id=?')
      .get(id)
    if (!session) return c.json({ error: 'not found' }, 404)
    const tools = db
      .prepare(`
      SELECT tool_use_id, tool_name, ts, duration_ms, error
      FROM tool_calls WHERE session_id=? ORDER BY ts ASC
    `)
      .all(id) as Record<string, unknown>[]
    return c.json({ session: session as Record<string, unknown>, tools }, 200)
  })

  app.openapi(getSessionSubagents, (c) => {
    const { id } = c.req.valid('param')
    if (!UUID_RE.test(id)) return c.json({ error: 'invalid session id' }, 400)
    let subagents: z.infer<typeof SubagentSchema>[]
    try {
      subagents = z.array(SubagentSchema).parse(
        db
          .prepare(`
        SELECT agent_id, parent_tool_use_id, agent_type, description, cwd,
               started_at, ended_at, duration_ms, event_count,
               input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
               total_tokens, effective_tokens
        FROM subagent_sessions
        WHERE parent_session_id = ?
        ORDER BY started_at ASC
      `)
          .all(id),
      )
    } catch (err) {
      return c.json(
        {
          error: `subagent_sessions row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }
    return c.json({ session_id: id, subagents }, 200)
  })

  app.openapi(getSubagentConversation, (c) => {
    const { id, agent_id } = c.req.valid('param')
    if (!UUID_RE.test(id)) return c.json({ error: 'invalid session id' }, 400)
    if (!AGENT_ID_RE.test(agent_id))
      return c.json({ error: 'invalid agent id' }, 400)
    const { from, to, limit, offset } = c.req.valid('query')
    // Verify the agent belongs to this session before reading its JSONL.
    // Pull cwd from the same row so we can return it instead of leaking the JSONL filepath.
    const row = db
      .prepare(
        `SELECT cwd FROM subagent_sessions WHERE agent_id = ? AND parent_session_id = ? LIMIT 1`,
      )
      .get(agent_id, id) as { cwd: string | null } | undefined
    if (!row) return c.json({ error: 'subagent not found' }, 404)
    const result = readSubagent(db, agent_id, {
      from_ms: from ? Date.parse(from) : undefined,
      to_ms: to ? Date.parse(to) : undefined,
      limit,
      offset,
    })
    if (!result) return c.json({ error: 'subagent not found' }, 404)
    return c.json(
      {
        agent_id,
        parent_session_id: id,
        cwd: row.cwd,
        total: result.total,
        events: result.events as unknown as Record<string, unknown>[],
      },
      200,
    )
  })

  app.openapi(getSessionConversation, (c) => {
    const { id } = c.req.valid('param')
    const { from, to, limit, offset } = c.req.valid('query')
    const result = readSession(db, id, {
      from_ms: from ? Date.parse(from) : undefined,
      to_ms: to ? Date.parse(to) : undefined,
      limit,
      offset,
    })
    if (!result) return c.json({ error: 'session JSONL not found' }, 404)
    const cwdRow = db
      .prepare(`SELECT cwd FROM sessions WHERE session_id = ? LIMIT 1`)
      .get(id) as { cwd: string | null } | undefined
    return c.json(
      {
        session_id: id,
        cwd: cwdRow?.cwd ?? null,
        total: result.total,
        events: result.events as unknown as Record<string, unknown>[],
      },
      200,
    )
  })

  app.openapi(getSessionTimeline, (c) => {
    const { id } = c.req.valid('param')
    if (!UUID_RE.test(id)) return c.json({ error: 'invalid session id' }, 400)

    try {
      const session = db
        .prepare(
          `SELECT started_at, ended_at FROM sessions WHERE session_id = ? LIMIT 1`,
        )
        .get(id) as
        | { started_at: string | null; ended_at: string | null }
        | undefined
      if (!session) return c.json({ error: 'session not found' }, 404)

      // Date.parse returns NaN on null/empty/malformed strings. Refuse to
      // synthesize a bogus zero-anchor; the chart's tToX would otherwise
      // collapse every event to one pixel and fail Zod validation.
      const startedMs = session.started_at
        ? Date.parse(session.started_at)
        : NaN
      if (!Number.isFinite(startedMs)) {
        return c.json({ error: 'session has no usable start timestamp' }, 422)
      }
      const endedRaw = session.ended_at ? Date.parse(session.ended_at) : NaN
      const endedMs = Number.isFinite(endedRaw) ? endedRaw : null
      const durationMs = (endedMs ?? Date.now()) - startedMs

      let tools: z.infer<typeof ToolCallSchema>[]
      try {
        tools = z.array(ToolCallSchema).parse(
          db
            .prepare(`
          SELECT tool_use_id, tool_name, ts, duration_ms, error
          FROM tool_calls WHERE session_id = ? ORDER BY ts ASC
        `)
            .all(id),
        )
      } catch (err) {
        return c.json(
          {
            error: `tool_calls row validation failed: ${err instanceof Error ? err.message : String(err)}`,
          },
          500,
        )
      }

      let subs: z.infer<typeof SubagentSummarySchema>[]
      try {
        subs = z.array(SubagentSummarySchema).parse(
          db
            .prepare(`
          SELECT agent_id, parent_tool_use_id, agent_type, description, total_tokens
          FROM subagent_sessions WHERE parent_session_id = ?
        `)
            .all(id),
        )
      } catch (err) {
        return c.json(
          {
            error: `subagent_sessions row validation failed: ${err instanceof Error ? err.message : String(err)}`,
          },
          500,
        )
      }
      const subByToolUse = new Map<
        string,
        z.infer<typeof SubagentSummarySchema>
      >()
      for (const s of subs) {
        if (s.parent_tool_use_id) subByToolUse.set(s.parent_tool_use_id, s)
      }

      const main_lane: {
        timestamp_ms: number
        tool_use_id: string
        tool_name: string
        duration_ms: number | null
        error: string | null
      }[] = []
      const agent_lanes: {
        tool_use_id: string
        label: string
        agent_type: string | null
        agent_id: string | null
        started_ms: number
        ended_ms: number
        token_cost: number | null
      }[] = []
      const skill_markers: {
        timestamp_ms: number
        skill_name: string | null
        tool_use_id: string
      }[] = []
      const error_markers: {
        timestamp_ms: number
        tool_name: string
        message: string
        tool_use_id: string
      }[] = []

      for (const t of tools) {
        const tsMs = Date.parse(t.ts)
        if (!Number.isFinite(tsMs)) {
          continue
        }
        if (t.tool_name === 'Agent' || t.tool_name === 'Task') {
          const sub = subByToolUse.get(t.tool_use_id)
          const dur = t.duration_ms ?? 0
          agent_lanes.push({
            tool_use_id: t.tool_use_id,
            // When sub is missing the Agent tool ran but its subagent JSONL
            // wasn't synced (regex miss, in-flight ingest, etc). Surface the
            // gap rather than masquerading as a generic "agent".
            label:
              sub?.description ??
              sub?.agent_type ??
              (sub ? 'agent' : 'agent (unsynced)'),
            agent_type: sub?.agent_type ?? null,
            agent_id: sub?.agent_id ?? null,
            started_ms: tsMs,
            ended_ms: tsMs + dur,
            token_cost: sub?.total_tokens ?? null,
          })
        } else if (t.tool_name === 'Skill') {
          // tool_calls doesn't persist tool_input, so the actual skill name
          // (e.g. "update-config") isn't recoverable here. Returning null is
          // honest; surfacing the real name needs an ingest-side change.
          skill_markers.push({
            timestamp_ms: tsMs,
            skill_name: null,
            tool_use_id: t.tool_use_id,
          })
        } else {
          main_lane.push({
            timestamp_ms: tsMs,
            tool_use_id: t.tool_use_id,
            tool_name: t.tool_name,
            duration_ms: t.duration_ms,
            error: t.error,
          })
        }
        if (t.error) {
          error_markers.push({
            timestamp_ms: tsMs,
            tool_name: t.tool_name,
            message: t.error,
            tool_use_id: t.tool_use_id,
          })
        }
      }

      return c.json(
        {
          session_id: id,
          started_ms: startedMs,
          ended_ms: endedMs,
          duration_ms: durationMs,
          main_lane,
          agent_lanes,
          skill_markers,
          error_markers,
        },
        200,
      )
    } catch (_err) {
      return c.json({ error: 'internal error building timeline' }, 500)
    }
  })

  app.openapi(postLiveMessage, async (c) => {
    const { sid } = c.req.valid('param')
    if (!UUID_RE.test(sid)) return c.json({ error: 'invalid session id' }, 400)
    const { text } = c.req.valid('json')
    const task = db
      .prepare(
        `SELECT task_id FROM ops_tasks WHERE session_id=? AND status='running' LIMIT 1`,
      )
      .get(sid) as { task_id: string } | undefined
    if (!task) return c.json({ error: 'no running task for this session' }, 404)
    const ok = injectMessage(db, task.task_id, text)
    return c.json({ ok }, 200)
  })

  app.openapi(postSync, (c) => {
    syncSessions(db).catch((_e) => {})
    return c.json({ started: true }, 200)
  })

  return app
}
