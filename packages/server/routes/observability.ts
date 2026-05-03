import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { parseRange } from '../lib/daybucket'

const RQ = z.object({
  range: z.enum(['today', '7d', '30d']).optional().default('7d'),
})

function dayFilter(range: string, col = 'timestamp') {
  if (range === 'today')
    return `DATE(${col},'localtime') = DATE('now','localtime')`
  if (range === '7d')
    return `DATE(${col},'localtime') >= DATE('now','-6 days','localtime')`
  return `DATE(${col},'localtime') >= DATE('now','-29 days','localtime')`
}

const getTokens = createRoute({
  method: 'get',
  path: '/usage/tokens',
  tags: ['Observability'],
  summary: 'Daily token breakdown by model + source',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            totals: z.record(z.string(), z.number().nullable()),
            daily: z.array(
              z.object({
                date: z.string(),
                model: z.string(),
                source: z.string(),
                input_tokens: z.number(),
                output_tokens: z.number(),
                cache_read_tokens: z.number(),
                cache_create_tokens: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getCache = createRoute({
  method: 'get',
  path: '/usage/cache',
  tags: ['Observability'],
  summary: 'Cache efficiency + daily trend',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            hit_rate: z.number(),
            low_sample: z.boolean(),
            billable_tokens: z.number(),
            daily: z.array(
              z.object({
                date: z.string(),
                hit_rate: z.number(),
                billable_tokens: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getToolLatency = createRoute({
  method: 'get',
  path: '/tools/latency',
  tags: ['Observability'],
  summary: 'Per-tool p50/p95/max/error-rate',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            tools: z.array(
              z.object({
                tool_name: z.string(),
                call_count: z.number(),
                p50_ms: z.number().nullable(),
                p95_ms: z.number().nullable(),
                max_ms: z.number().nullable(),
                error_rate: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getHookActivity = createRoute({
  method: 'get',
  path: '/hooks/activity',
  tags: ['Observability'],
  summary: 'Hook execution activity by day',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            totalFires: z.number(),
            daily: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getByProject = createRoute({
  method: 'get',
  path: '/sessions/by-project',
  tags: ['Observability'],
  summary: 'Sessions grouped by project (cwd)',
  request: { query: RQ },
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
                tool_count: z.number().nullable(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getAgentFanout = createRoute({
  method: 'get',
  path: '/tools/agent-fanout',
  tags: ['Observability'],
  summary: 'Sessions that used the Agent tool',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            sessions: z.array(
              z.object({
                session_id: z.string(),
                title: z.string().nullable(),
                agent_calls: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getEditDecisions = createRoute({
  method: 'get',
  path: '/tools/edit-decisions',
  tags: ['Observability'],
  summary: 'Edit/Write tool accept-rate from tool_decision events',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            total: z.number(),
            accepted: z.number(),
            accept_rate: z.number().nullable(),
            low_sample: z.boolean(),
            by_tool: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getProductivity = createRoute({
  method: 'get',
  path: '/activity/productivity',
  tags: ['Observability'],
  summary: 'OTEL commit/PR/LOC counters',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            totals: z.record(z.string(), z.number()),
            daily: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getPressure = createRoute({
  method: 'get',
  path: '/system/pressure',
  tags: ['Observability'],
  summary: 'Retry exhaustion, compactions, recent API errors',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            retry_exhaustion_count: z.number(),
            retry_threshold: z.number(),
            compaction_count: z.number(),
            recent_api_errors: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getAttention = createRoute({
  method: 'get',
  path: '/attention',
  tags: ['Observability'],
  summary: 'Aggregated attention / alert feed',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            issues: z.array(
              z.object({ type: z.string(), message: z.string() }),
            ),
            all_clear: z.boolean(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getToolSequences = createRoute({
  method: 'get',
  path: '/tools/sequences',
  tags: ['Observability'],
  summary: 'Tool n-gram transitions and thrash detection',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            transitions: z.array(
              z.object({ from: z.string(), to: z.string(), count: z.number() }),
            ),
            thrashing_sessions: z.array(
              z.object({
                session_id: z.string(),
                pair: z.string(),
                cycles: z.number(),
              }),
            ),
            low_sample: z.boolean(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getCacheRegression = createRoute({
  method: 'get',
  path: '/usage/cache/regression',
  tags: ['Observability'],
  summary: 'Cache hit-rate regression vs trailing median',
  request: {
    query: z.object({
      window: z.enum(['7d', '14d', '30d']).optional().default('7d'),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            today_rate: z.number(),
            trailing_median: z.number(),
            delta_pct: z.number(),
            regression_start_date: z.string().nullable(),
            severity: z.enum(['ok', 'warn', 'alert']),
            low_sample: z.boolean(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getCostByOutcome = createRoute({
  method: 'get',
  path: '/sessions/cost-by-outcome',
  tags: ['Observability'],
  summary: 'Session cost bucketed by outcome',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            by_outcome: z.array(
              z.object({
                outcome: z.string(),
                session_count: z.number(),
                total_cost: z.number(),
                median_cost: z.number().nullable(),
              }),
            ),
            daily: z.array(
              z.object({
                date: z.string(),
                errored: z.number(),
                rate_limited: z.number(),
                truncated: z.number(),
                unfinished: z.number(),
                ok: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getDecisionLatency = createRoute({
  method: 'get',
  path: '/decisions/latency',
  tags: ['Observability'],
  summary: 'HITL decision response-time distribution',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            p50_min: z.number().nullable(),
            p95_min: z.number().nullable(),
            max_min: z.number().nullable(),
            pending_past_p95: z.number(),
            histogram: z.array(
              z.object({ bucket: z.string(), count: z.number() }),
            ),
            low_sample: z.boolean(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getCompactionCliff = createRoute({
  method: 'get',
  path: '/sessions/compaction-cliff',
  tags: ['Observability'],
  summary: 'Sessions that compacted 2+ times',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            sessions: z.array(
              z.object({
                session_id: z.string(),
                title: z.string().nullable(),
                compaction_count: z.number(),
                cost_usd: z.number().nullable(),
                total_tokens: z.number().nullable(),
                tool_count: z.number(),
              }),
            ),
            low_sample: z.boolean(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getEditMisses = createRoute({
  method: 'get',
  path: '/tools/edit-misses',
  tags: ['Observability'],
  summary: 'Edit/MultiEdit failure rate (all tool_success=0 events)',
  request: { query: RQ },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            failure_count: z.number(),
            total_edits: z.number(),
            failure_rate: z.number().nullable(),
            low_sample: z.boolean(),
            daily: z.array(
              z.object({
                date: z.string(),
                failure_count: z.number(),
                total_edits: z.number(),
              }),
            ),
            top_sessions: z.array(
              z.object({ session_id: z.string(), failure_count: z.number() }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

export function observabilityRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(getTokens, (c) => {
    const range = parseRange(c.req.valid('query').range)
    let df: string
    if (range === 'today') df = "date = DATE('now','localtime')"
    else if (range === '7d') df = "date >= DATE('now','-6 days','localtime')"
    else df = "date >= DATE('now','-29 days','localtime')"
    const daily = db
      .prepare(
        `SELECT date, model, source, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_create_tokens) AS cache_create_tokens FROM token_usage WHERE ${df} GROUP BY date, model, source ORDER BY date DESC, model`,
      )
      .all() as {
      date: string
      model: string
      source: string
      input_tokens: number
      output_tokens: number
      cache_read_tokens: number
      cache_create_tokens: number
    }[]
    const totals = db
      .prepare(
        `SELECT SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_create_tokens) AS cache_create_tokens FROM token_usage WHERE ${df}`,
      )
      .get() as Record<string, number | null>
    return c.json({ totals, daily }, 200)
  })

  app.openapi(getCache, (c) => {
    const range = parseRange(c.req.valid('query').range)
    let df: string
    if (range === 'today') df = "date = DATE('now','localtime')"
    else if (range === '7d') df = "date >= DATE('now','-6 days','localtime')"
    else df = "date >= DATE('now','-29 days','localtime')"
    const t = db
      .prepare(
        `SELECT SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${df}`,
      )
      .get() as { input: number; cache_read: number; cache_create: number }
    const billable =
      (t.input ?? 0) + (t.cache_read ?? 0) + (t.cache_create ?? 0)
    const daily = (
      db
        .prepare(
          `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${df} GROUP BY date ORDER BY date`,
        )
        .all() as Array<{
        date: string
        input: number
        cache_read: number
        cache_create: number
      }>
    ).map((d) => {
      const b = (d.input ?? 0) + (d.cache_read ?? 0) + (d.cache_create ?? 0)
      return {
        date: d.date,
        hit_rate: b > 0 ? (d.cache_read ?? 0) / b : 0,
        billable_tokens: b,
      }
    })
    return c.json(
      {
        hit_rate: billable > 0 ? (t.cache_read ?? 0) / billable : 0,
        low_sample: billable < 10_000,
        billable_tokens: billable,
        daily,
      },
      200,
    )
  })

  app.openapi(getToolLatency, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range, 'ts')
    const tools = db
      .prepare(
        `SELECT tool_name, COUNT(*) AS call_count, MAX(duration_ms) AS max_ms, SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS error_count FROM tool_calls WHERE duration_ms IS NOT NULL AND ${df} GROUP BY tool_name`,
      )
      .all() as Array<{
      tool_name: string
      call_count: number
      max_ms: number
      error_count: number
    }>
    const result = tools.map((t) => {
      const durations = (
        db
          .prepare(
            `SELECT duration_ms FROM tool_calls WHERE tool_name=? AND duration_ms IS NOT NULL AND ${df} ORDER BY duration_ms`,
          )
          .all(t.tool_name) as Array<{ duration_ms: number }>
      ).map((r) => r.duration_ms)
      return {
        tool_name: t.tool_name,
        call_count: t.call_count,
        p50_ms: durations[Math.floor(durations.length * 0.5)] ?? null,
        p95_ms:
          durations[
            Math.min(Math.floor(durations.length * 0.95), durations.length - 1)
          ] ?? null,
        max_ms: t.max_ms,
        error_rate: t.call_count > 0 ? t.error_count / t.call_count : 0,
      }
    })
    return c.json(
      { tools: result.sort((a, b) => (b.p95_ms ?? 0) - (a.p95_ms ?? 0)) },
      200,
    )
  })

  app.openapi(getHookActivity, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range)
    const daily = db
      .prepare(
        `SELECT tool_name AS hook_name, DATE(timestamp,'localtime') AS date, COUNT(*) AS fires FROM otel_events WHERE event_name='hook_execution_start' AND ${df} GROUP BY hook_name, date`,
      )
      .all() as Record<string, unknown>[]
    return c.json(
      {
        totalFires: daily.reduce(
          (a, r) => a + ((r as { fires: number }).fires ?? 0),
          0,
        ),
        daily,
      },
      200,
    )
  })

  app.openapi(getByProject, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range, 'started_at')
    const projects = db
      .prepare(
        `SELECT cwd, COUNT(*) AS session_count, SUM(effective_tokens) AS effective_tokens, SUM((SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = s.session_id)) AS tool_count FROM sessions s WHERE cwd IS NOT NULL AND ${df} GROUP BY cwd ORDER BY effective_tokens DESC LIMIT 20`,
      )
      .all() as {
      cwd: string
      session_count: number
      effective_tokens: number | null
      tool_count: number | null
    }[]
    return c.json({ projects }, 200)
  })

  app.openapi(getAgentFanout, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range, 'ts')
    const sessions = db
      .prepare(
        `SELECT tc.session_id, s.title, COUNT(*) AS agent_calls FROM tool_calls tc JOIN sessions s ON s.session_id = tc.session_id WHERE tc.tool_name='Agent' AND ${df} GROUP BY tc.session_id ORDER BY agent_calls DESC LIMIT 20`,
      )
      .all() as {
      session_id: string
      title: string | null
      agent_calls: number
    }[]
    return c.json({ sessions }, 200)
  })

  app.openapi(getEditDecisions, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range)
    const by_tool = db
      .prepare(
        `SELECT tool_name, decision, COUNT(*) AS count FROM otel_events WHERE event_name='tool_decision' AND tool_name IN ('Edit','MultiEdit','Write','NotebookEdit') AND ${df} GROUP BY tool_name, decision`,
      )
      .all() as Array<{ tool_name: string; decision: string; count: number }>
    const total = by_tool.reduce((a, r) => a + r.count, 0)
    const accepted = by_tool
      .filter((r) => r.decision === 'accept')
      .reduce((a, r) => a + r.count, 0)
    return c.json(
      {
        total,
        accepted,
        accept_rate: total > 0 ? accepted / total : null,
        low_sample: total < 10,
        by_tool: by_tool as Record<string, unknown>[],
      },
      200,
    )
  })

  app.openapi(getProductivity, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range)
    const metrics = [
      'claude_code.commit.count',
      'claude_code.pull_request.count',
      'claude_code.lines_of_code.count',
    ]
    const totals: Record<string, number> = {}
    for (const m of metrics) {
      const row = db
        .prepare(
          `SELECT SUM(value) AS total FROM otel_metrics WHERE metric_name=? AND ${df}`,
        )
        .get(m) as { total: number | null }
      totals[m] = row.total ?? 0
    }
    const daily = db
      .prepare(
        `SELECT DATE(timestamp,'localtime') AS date, metric_name, SUM(value) AS total FROM otel_metrics WHERE metric_name IN ('claude_code.commit.count','claude_code.pull_request.count','claude_code.lines_of_code.count') AND ${df} GROUP BY date, metric_name ORDER BY date`,
      )
      .all() as Record<string, unknown>[]
    return c.json({ totals, daily }, 200)
  })

  app.openapi(getPressure, (c) => {
    const maxRetries =
      parseInt(process.env.CLAUDE_CODE_MAX_RETRIES ?? '10', 10) || 10
    const exhausted = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM otel_events WHERE event_name='api_request' AND attempt_count >= ? AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`,
        )
        .get(maxRetries) as { n: number }
    ).n
    const compactions = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM otel_events WHERE event_name='compaction' AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`,
        )
        .get() as { n: number }
    ).n
    const recent_api_errors = db
      .prepare(
        `SELECT event_name, tool_name, error_message, status_code, attempt_count, timestamp FROM otel_events WHERE event_name='api_error' AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime') ORDER BY timestamp DESC LIMIT 10`,
      )
      .all() as Record<string, unknown>[]
    return c.json(
      {
        retry_exhaustion_count: exhausted,
        retry_threshold: maxRetries,
        compaction_count: compactions,
        recent_api_errors,
      },
      200,
    )
  })

  app.openapi(getAttention, (c) => {
    const issues: Array<{ type: string; message: string }> = []
    const stale = db
      .prepare(
        `SELECT session_id, started_at FROM sessions WHERE ended_at IS NULL AND started_at < DATETIME('now','-15 minutes') LIMIT 5`,
      )
      .all() as Array<{ session_id: string; started_at: string }>
    for (const s of stale)
      issues.push({
        type: 'stuck_session',
        message: `Session ${s.session_id.slice(0, 8)} running since ${s.started_at}`,
      })
    const errorCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM otel_events WHERE event_name='api_error' AND timestamp > DATETIME('now','-5 minutes')`,
        )
        .get() as { n: number }
    ).n
    if (errorCount >= 3)
      issues.push({
        type: 'api_errors',
        message: `${errorCount} API errors in the last 5 minutes`,
      })
    // P2: cache regression alert
    try {
      const cd = db
        .prepare(
          `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE date >= DATE('now','-7 days','localtime') GROUP BY date ORDER BY date`,
        )
        .all() as Array<{
        date: string
        input: number
        cache_read: number
        cache_create: number
      }>
      const cr = cd.map((d) => {
        const b = (d.input ?? 0) + (d.cache_read ?? 0) + (d.cache_create ?? 0)
        return { rate: b > 0 ? (d.cache_read ?? 0) / b : 0, billable: b }
      })
      const todayCr = cr[cr.length - 1]
      if (todayCr && todayCr.billable >= 10_000) {
        const tr = cr
          .slice(0, -1)
          .filter((r) => r.billable > 0)
          .map((r) => r.rate)
          .sort((a, b) => a - b)
        if (tr.length > 0) {
          const median = tr[Math.floor(tr.length / 2)] ?? 0
          const delta = (todayCr.rate - median) * 100
          if (delta <= -20)
            issues.push({
              type: 'cache_regression',
              message: `Cache hit rate dropped ${Math.abs(delta).toFixed(1)}pp below recent median`,
            })
          else if (delta <= -10)
            issues.push({
              type: 'cache_regression',
              message: `Cache hit rate down ${Math.abs(delta).toFixed(1)}pp vs recent median`,
            })
        }
      }
    } catch {
      /* non-fatal */
    }
    return c.json({ issues, all_clear: issues.length === 0 }, 200)
  })

  app.openapi(getToolSequences, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range, 'ts')
    const rows = db
      .prepare(
        `SELECT session_id, tool_name FROM tool_calls WHERE ${df} ORDER BY session_id, ts`,
      )
      .all() as Array<{ session_id: string; tool_name: string }>

    const sessionTools = new Map<string, string[]>()
    for (const row of rows) {
      const arr = sessionTools.get(row.session_id)
      if (arr) arr.push(row.tool_name)
      else sessionTools.set(row.session_id, [row.tool_name])
    }

    const transitionCounts = new Map<string, number>()
    for (const tools of sessionTools.values()) {
      for (let i = 1; i < tools.length; i++) {
        const key = `${tools[i - 1]}\t${tools[i]}`
        transitionCounts.set(key, (transitionCounts.get(key) ?? 0) + 1)
      }
    }

    const transitions = Array.from(transitionCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([key, count]) => {
        const [from = '', to = ''] = key.split('\t')
        return { from, to, count }
      })

    // Thrash: ≥4 alternations = A,B,A,B,A,B,A,B (cycles >= 4 per issue spec)
    const thrashing: Array<{
      session_id: string
      pair: string
      cycles: number
    }> = []
    for (const [session_id, tools] of sessionTools) {
      if (tools.length < 8) continue
      const best = new Map<string, number>()
      for (let i = 0; i < tools.length - 1; i++) {
        const a = tools[i],
          b = tools[i + 1]
        if (a === b) continue
        let cycles = 1,
          j = i + 2
        while (j + 1 < tools.length && tools[j] === a && tools[j + 1] === b) {
          cycles++
          j += 2
        }
        if (cycles >= 4) {
          const pair = `${a}→${b}`
          best.set(pair, Math.max(best.get(pair) ?? 0, cycles))
        }
      }
      for (const [pair, cycles] of best)
        thrashing.push({ session_id, pair, cycles })
    }
    thrashing.sort((a, b) => b.cycles - a.cycles)

    return c.json(
      {
        transitions,
        thrashing_sessions: thrashing.slice(0, 20),
        low_sample: rows.length < 100,
      },
      200,
    )
  })

  app.openapi(getCacheRegression, (c) => {
    const win = c.req.valid('query').window
    let days: number
    if (win === '30d') days = 30
    else if (win === '14d') days = 14
    else days = 7
    const cd = db
      .prepare(
        `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE date >= DATE('now','-${days} days','localtime') GROUP BY date ORDER BY date`,
      )
      .all() as Array<{
      date: string
      input: number
      cache_read: number
      cache_create: number
    }>
    const rates = cd.map((d) => {
      const b = (d.input ?? 0) + (d.cache_read ?? 0) + (d.cache_create ?? 0)
      return {
        date: d.date,
        rate: b > 0 ? (d.cache_read ?? 0) / b : 0,
        billable: b,
      }
    })
    const today = rates[rates.length - 1]
    const today_rate = today?.rate ?? 0
    const today_billable = today?.billable ?? 0
    const trailingRates = rates
      .slice(0, -1)
      .filter((r) => r.billable > 0)
      .map((r) => r.rate)
      .sort((a, b) => a - b)
    const trailing_median =
      trailingRates.length > 0
        ? (trailingRates[Math.floor(trailingRates.length / 2)] ?? 0)
        : 0
    const delta_pct = (today_rate - trailing_median) * 100
    let severity: 'ok' | 'warn' | 'alert' = 'ok'
    if (delta_pct <= -20) severity = 'alert'
    else if (delta_pct <= -10) severity = 'warn'
    // regression_start_date: first day where rate fell below the warn threshold (median - 10pp)
    let regression_start_date: string | null = null
    if (severity !== 'ok') {
      const threshold = trailing_median - 0.1
      for (const r of rates) {
        if (r.billable > 0 && r.rate < threshold) {
          regression_start_date = r.date
          break
        }
      }
    }
    return c.json(
      {
        today_rate,
        trailing_median,
        delta_pct,
        regression_start_date,
        severity,
        low_sample: today_billable < 10_000,
      },
      200,
    )
  })

  app.openapi(getCostByOutcome, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range, 'started_at')
    const buckets: Array<[string, string]> = [
      ['errored', 'error_count > 0'],
      ['rate_limited', 'error_count = 0 AND rate_limit_hit = 1'],
      [
        'truncated',
        "error_count = 0 AND rate_limit_hit = 0 AND stop_reason = 'max_tokens'",
      ],
      [
        'unfinished',
        "error_count = 0 AND rate_limit_hit = 0 AND ended_at IS NULL AND (stop_reason IS NULL OR stop_reason != 'max_tokens') AND started_at < DATETIME('now','-1 hour')",
      ],
      [
        'ok',
        "error_count = 0 AND rate_limit_hit = 0 AND ended_at IS NOT NULL AND (stop_reason IS NULL OR stop_reason != 'max_tokens')",
      ],
    ]
    const by_outcome = buckets.map(([outcome, where]) => {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS session_count, COALESCE(SUM(cost_usd),0) AS total_cost FROM sessions WHERE ${where} AND ${df}`,
        )
        .get() as { session_count: number; total_cost: number }
      const costs = (
        db
          .prepare(
            `SELECT cost_usd FROM sessions WHERE ${where} AND ${df} AND cost_usd IS NOT NULL ORDER BY cost_usd`,
          )
          .all() as Array<{ cost_usd: number }>
      ).map((r) => r.cost_usd)
      return {
        outcome,
        session_count: row.session_count,
        total_cost: row.total_cost,
        median_cost:
          costs.length > 0
            ? (costs[Math.floor(costs.length / 2)] ?? null)
            : null,
      }
    })
    const daily = db
      .prepare(`
      SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN COALESCE(cost_usd,0) ELSE 0 END) AS errored,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=1 THEN COALESCE(cost_usd,0) ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND stop_reason='max_tokens' THEN COALESCE(cost_usd,0) ELSE 0 END) AS truncated,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND ended_at IS NULL AND (stop_reason IS NULL OR stop_reason!='max_tokens') AND started_at < DATETIME('now','-1 hour') THEN COALESCE(cost_usd,0) ELSE 0 END) AS unfinished,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND ended_at IS NOT NULL AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN COALESCE(cost_usd,0) ELSE 0 END) AS ok
      FROM sessions WHERE ${df} GROUP BY date ORDER BY date
    `)
      .all() as Array<{
      date: string
      errored: number
      rate_limited: number
      truncated: number
      unfinished: number
      ok: number
    }>
    return c.json({ by_outcome, daily }, 200)
  })

  app.openapi(getDecisionLatency, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range, 'created_at')
    const latencies = (
      db
        .prepare(
          `SELECT (JULIANDAY(answered_at) - JULIANDAY(created_at)) * 1440.0 AS lat_min FROM ops_decisions WHERE status='answered' AND answered_at IS NOT NULL AND ${df} ORDER BY lat_min`,
        )
        .all() as Array<{ lat_min: number }>
    ).map((r) => r.lat_min)
    const n = latencies.length
    const p50_min = n > 0 ? (latencies[Math.floor(n * 0.5)] ?? null) : null
    const p95_min =
      n > 0 ? (latencies[Math.min(Math.floor(n * 0.95), n - 1)] ?? null) : null
    const max_min = n > 0 ? (latencies[n - 1] ?? null) : null
    const pending_past_p95 =
      p95_min != null
        ? (
            db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM ops_decisions WHERE status='pending' AND (JULIANDAY('now') - JULIANDAY(created_at)) * 1440.0 > ?`,
              )
              .get(p95_min) as { cnt: number }
          ).cnt
        : 0
    const BUCKETS: Array<[string, number, number]> = [
      ['<1m', 0, 1],
      ['1-5m', 1, 5],
      ['5-30m', 5, 30],
      ['30m-2h', 30, 120],
      ['2-8h', 120, 480],
      ['8-24h', 480, 1440],
      ['24h+', 1440, Infinity],
    ]
    const histogram = BUCKETS.map(([bucket, lo, hi]) => ({
      bucket,
      count: latencies.filter(
        (l) => l >= lo && (hi === Infinity ? true : l < hi),
      ).length,
    }))
    return c.json(
      {
        p50_min,
        p95_min,
        max_min,
        pending_past_p95,
        histogram,
        low_sample: n < 5,
      },
      200,
    )
  })

  app.openapi(getCompactionCliff, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range)
    const tcDf = dayFilter(range, 'tc.ts')
    const result = db
      .prepare(`
      SELECT oe.session_id, s.title, COUNT(*) AS compaction_count, s.cost_usd, s.total_tokens,
        (SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = oe.session_id AND ${tcDf}) AS tool_count
      FROM otel_events oe LEFT JOIN sessions s ON s.session_id = oe.session_id
      WHERE oe.event_name='compaction' AND ${df}
      GROUP BY oe.session_id HAVING compaction_count >= 2
      ORDER BY compaction_count DESC LIMIT 20
    `)
      .all() as Array<{
      session_id: string
      title: string | null
      compaction_count: number
      cost_usd: number | null
      total_tokens: number | null
      tool_count: number
    }>
    return c.json({ sessions: result, low_sample: result.length === 0 }, 200)
  })

  app.openapi(getEditMisses, (c) => {
    const range = parseRange(c.req.valid('query').range)
    const df = dayFilter(range)
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS total_edits, SUM(CASE WHEN tool_success=0 THEN 1 ELSE 0 END) AS failure_count FROM otel_events WHERE event_name='tool_result' AND tool_name IN ('Edit','MultiEdit') AND ${df}`,
      )
      .get() as { total_edits: number; failure_count: number }
    const total_edits = totals.total_edits ?? 0
    const failure_count = totals.failure_count ?? 0
    const daily = db
      .prepare(`
      SELECT DATE(timestamp,'localtime') AS date,
        COUNT(*) AS total_edits,
        SUM(CASE WHEN tool_success=0 THEN 1 ELSE 0 END) AS failure_count
      FROM otel_events WHERE event_name='tool_result' AND tool_name IN ('Edit','MultiEdit') AND ${df}
      GROUP BY date ORDER BY date
    `)
      .all() as Array<{
      date: string
      total_edits: number
      failure_count: number
    }>
    const top_sessions = db
      .prepare(`
      SELECT session_id, COUNT(*) AS failure_count FROM otel_events
      WHERE event_name='tool_result' AND tool_name IN ('Edit','MultiEdit') AND tool_success=0 AND ${df} AND session_id IS NOT NULL
      GROUP BY session_id ORDER BY failure_count DESC LIMIT 10
    `)
      .all() as Array<{ session_id: string; failure_count: number }>
    return c.json(
      {
        failure_count,
        total_edits,
        failure_rate: total_edits > 0 ? failure_count / total_edits : null,
        low_sample: total_edits < 10,
        daily,
        top_sessions,
      },
      200,
    )
  })

  return app
}
