import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import {
  AttentionIssueSchema,
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  CompactionCliffResponseSchema,
  CostByOutcomeResponseSchema,
  DecisionLatencyResponseSchema,
  EditMissesResponseSchema,
  ToolLatencySchema,
  ToolSequencesResponseSchema,
  TokenUsageResponseSchema,
} from '@helios/core'
import { config } from '../config'
import { dateFilterFor, parseRange } from '../lib/daybucket'
import {
  getCacheMetrics,
  LOW_SAMPLE_BILLABLE_THRESHOLD,
} from '../lib/queries/cache-metrics'
import {
  CACHE_REGRESSION_WARN_PP,
  classifyCacheRegression,
} from '../lib/queries/cache-regression'
import { CountRowSchema } from '../lib/queries/common'
import { getTokenUsage } from '../lib/queries/token-usage'
import { getToolLatency as getToolLatencyQuery } from '../lib/queries/tool-latency'
import {
  analyzeToolSequences,
  TOOLSEQ_LOW_SAMPLE_THRESHOLD,
} from '../lib/queries/tool-sequences'

const RangeQuerySchema = z.object({
  range: z.enum(['today', '24h', '7d', '30d']).optional().default('7d'),
})

const getTokens = createRoute({
  method: 'get',
  path: '/usage/tokens',
  tags: ['Observability'],
  summary: 'Daily token breakdown by model + source',
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: TokenUsageResponseSchema } },
      description: 'OK',
    },
  },
})

const getCache = createRoute({
  method: 'get',
  path: '/usage/cache',
  tags: ['Observability'],
  summary: 'Cache efficiency + daily trend',
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: CacheResponseSchema } },
      description: 'OK',
    },
  },
})

const ToolLatencyQuerySchema = RangeQuerySchema.extend({
  cwd: z.string().optional(),
})

const getToolLatency = createRoute({
  method: 'get',
  path: '/tools/latency',
  tags: ['Observability'],
  summary:
    'Per-tool p50/p95/max/error-rate. Optional ?cwd filters to sessions in that directory.',
  request: { query: ToolLatencyQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ tools: z.array(ToolLatencySchema) }),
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
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            totalFires: z.number(),
            uniqueSessions: z.number(),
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
  request: { query: RangeQuerySchema },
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
  request: { query: RangeQuerySchema },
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
  request: { query: RangeQuerySchema },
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
  request: { query: RangeQuerySchema },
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
            issues: z.array(AttentionIssueSchema),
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
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: ToolSequencesResponseSchema } },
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
        'application/json': { schema: CacheRegressionResponseSchema },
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
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: CostByOutcomeResponseSchema },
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
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: DecisionLatencyResponseSchema },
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
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: CompactionCliffResponseSchema },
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
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: EditMissesResponseSchema } },
      description: 'OK',
    },
  },
})

// All these queries build SQL conditionally (date filter, cwd join, etc) so
// they keep raw SQL and parse results through Zod row schemas. Not a fit for
// defineQuery's static-SQL constraint.
const FiresRowSchema = z.object({
  hook_name: z.string().nullable(),
  plugin_name: z.string().nullable(),
  date: z.string(),
  fires: z.number().int(),
})

const ObsByProjectRowSchema = z.object({
  cwd: z.string(),
  session_count: z.number().int(),
  effective_tokens: z.number().nullable(),
  tool_count: z.number().nullable(),
})

// session_id from tool_calls JOIN with sessions on session_id is non-null by
// construction — the JOIN drops orphan rows. Tighten to match the route's
// response contract.
const AgentFanoutRowSchema = z.object({
  session_id: z.string(),
  title: z.string().nullable(),
  agent_calls: z.number().int(),
})

const EditDecisionRowSchema = z.object({
  tool_name: z.string().nullable(),
  decision: z.string().nullable(),
  count: z.number().int(),
})

const MetricSumRowSchema = z.object({ total: z.number().nullable() })

const MetricDailyRowSchema = z.object({
  date: z.string(),
  metric_name: z.string(),
  total: z.number().nullable(),
})

const ApiErrorRowSchema = z.object({
  event_name: z.string().nullable(),
  tool_name: z.string().nullable(),
  error_message: z.string().nullable(),
  status_code: z.string().nullable(),
  attempt_count: z.number().nullable(),
  timestamp: z.iso.datetime().nullable(),
  model: z.string().nullable(),
  speed: z.string().nullable(),
  session_id: z.string().nullable(),
})

const StaleSessionRowSchema = z.object({
  session_id: z.string(),
  started_at: z.iso.datetime(),
})

const CacheTrendRowSchema = z.object({
  date: z.string(),
  input: z.number().nullable(),
  cache_read: z.number().nullable(),
  cache_create: z.number().nullable(),
})

const ToolSeqRowSchema = z.object({
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
})

const OutcomeBucketRowSchema = z.object({
  session_count: z.number().int(),
  total_cost: z.number(),
})

const CostUsdRowSchema = z.object({ cost_usd: z.number() })

const CostByOutcomeDailyRowSchema = z.object({
  date: z.string(),
  errored: z.number(),
  rate_limited: z.number(),
  truncated: z.number(),
  unfinished: z.number(),
  ok: z.number(),
})

const LatencyRowSchema = z.object({ lat_min: z.number() })
const PendingCountRowSchema = z.object({ cnt: z.number().int() })

const CompactionCliffRowSchema = z.object({
  session_id: z.string().nullable(),
  title: z.string().nullable(),
  compaction_count: z.number().int(),
  cost_usd: z.number().nullable(),
  total_tokens: z.number().nullable(),
  tool_count: z.number().int(),
})

const EditMissesTotalsRowSchema = z.object({
  total_edits: z.number().int().nullable(),
  failure_count: z.number().int().nullable(),
})

const EditMissesDailyRowSchema = z.object({
  date: z.string(),
  total_edits: z.number().int(),
  failure_count: z.number().int(),
})

const EditMissesSessionRowSchema = z.object({
  session_id: z.string(),
  failure_count: z.number().int(),
})

export function observabilityRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getTokens, (context) => {
    const range = parseRange(context.req.valid('query').range)
    return context.json(getTokenUsage(db, range), 200)
  })

  app.openapi(getCache, (context) => {
    const range = parseRange(context.req.valid('query').range)
    return context.json(getCacheMetrics(db, range), 200)
  })

  app.openapi(getToolLatency, (context) => {
    const { range, cwd } = context.req.valid('query')
    return context.json(getToolLatencyQuery(db, parseRange(range), cwd), 200)
  })

  app.openapi(getHookActivity, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range)
    const daily = z.array(FiresRowSchema).parse(
      db
        .prepare(
          `SELECT
               REPLACE(event_name, 'hook_', '') AS hook_name,
               plugin_name,
               DATE(timestamp,'localtime') AS date,
               COUNT(*) AS fires
             FROM otel_events
             WHERE event_name LIKE 'hook_%'
               AND ${dateFilter}
             GROUP BY hook_name, plugin_name, date
             ORDER BY date`,
        )
        .all(),
    )
    const totalFires = daily.reduce((sum, row) => sum + row.fires, 0)
    const uniqueSessions = z.object({ n: z.number().int() }).parse(
      db
        .prepare(
          `SELECT COUNT(DISTINCT session_id) AS n
             FROM otel_events
             WHERE event_name LIKE 'hook_%'
               AND ${dateFilter}
               AND session_id IS NOT NULL`,
        )
        .get(),
    ).n
    return context.json({ totalFires, uniqueSessions, daily }, 200)
  })

  app.openapi(getByProject, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range, 'started_at')
    const projects = z
      .array(ObsByProjectRowSchema)
      .parse(
        db
          .prepare(
            `SELECT cwd, COUNT(*) AS session_count, SUM(effective_tokens) AS effective_tokens, SUM((SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = s.session_id)) AS tool_count FROM sessions s WHERE cwd IS NOT NULL AND ${dateFilter} GROUP BY cwd ORDER BY effective_tokens DESC LIMIT 20`,
          )
          .all(),
      )
    return context.json({ projects }, 200)
  })

  app.openapi(getAgentFanout, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range, 'ts')
    const sessions = z
      .array(AgentFanoutRowSchema)
      .parse(
        db
          .prepare(
            `SELECT tc.session_id, s.title, COUNT(*) AS agent_calls FROM tool_calls tc JOIN sessions s ON s.session_id = tc.session_id WHERE tc.tool_name='Agent' AND ${dateFilter} GROUP BY tc.session_id ORDER BY agent_calls DESC LIMIT 20`,
          )
          .all(),
      )
    return context.json({ sessions }, 200)
  })

  app.openapi(getEditDecisions, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range)
    const by_tool = z
      .array(EditDecisionRowSchema)
      .parse(
        db
          .prepare(
            `SELECT tool_name, decision, COUNT(*) AS count FROM otel_events WHERE event_name='tool_decision' AND tool_name IN ('Edit','MultiEdit','Write','NotebookEdit') AND ${dateFilter} GROUP BY tool_name, decision`,
          )
          .all(),
      )
    const total = by_tool.reduce((sum, row) => sum + row.count, 0)
    const accepted = by_tool
      .filter((row) => row.decision === 'accept')
      .reduce((sum, row) => sum + row.count, 0)
    return context.json(
      {
        total,
        accepted,
        accept_rate: total > 0 ? accepted / total : null,
        low_sample: total < 10,
        by_tool,
      },
      200,
    )
  })

  app.openapi(getProductivity, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range)
    const metrics = [
      'claude_code.commit.count',
      'claude_code.pull_request.count',
      'claude_code.lines_of_code.count',
    ]
    const totals: Record<string, number> = {}
    for (const metric of metrics) {
      const row = MetricSumRowSchema.parse(
        db
          .prepare(
            `SELECT SUM(value) AS total FROM otel_metrics WHERE metric_name=? AND ${dateFilter}`,
          )
          .get(metric),
      )
      totals[metric] = row.total ?? 0
    }
    const daily = z
      .array(MetricDailyRowSchema)
      .parse(
        db
          .prepare(
            `SELECT DATE(timestamp,'localtime') AS date, metric_name, SUM(value) AS total FROM otel_metrics WHERE metric_name IN ('claude_code.commit.count','claude_code.pull_request.count','claude_code.lines_of_code.count') AND ${dateFilter} GROUP BY date, metric_name ORDER BY date`,
          )
          .all(),
      )
    return context.json({ totals, daily }, 200)
  })

  app.openapi(getPressure, (context) => {
    const maxRetries = config.claudeCodeMaxRetries
    const exhausted = CountRowSchema.parse(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM otel_events WHERE event_name='api_request' AND attempt_count >= ? AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`,
        )
        .get(maxRetries),
    ).n
    const compactions = CountRowSchema.parse(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM otel_events WHERE event_name='compaction' AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`,
        )
        .get(),
    ).n
    const recent_api_errors = z.array(ApiErrorRowSchema).parse(
      db
        .prepare(
          `SELECT event_name, tool_name,
                    CASE WHEN error_message = 'claude_code.' || event_name THEN NULL ELSE error_message END AS error_message,
                    status_code, attempt_count, timestamp, model, speed, session_id
             FROM otel_events
             WHERE event_name='api_error'
               AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')
             ORDER BY timestamp DESC
             LIMIT 10`,
        )
        .all(),
    )
    return context.json(
      {
        retry_exhaustion_count: exhausted,
        retry_threshold: maxRetries,
        compaction_count: compactions,
        recent_api_errors,
      },
      200,
    )
  })

  app.openapi(getAttention, (context) => {
    const issues: Array<{ type: string; message: string }> = []
    const stale = z
      .array(StaleSessionRowSchema)
      .parse(
        db
          .prepare(
            `SELECT session_id, started_at FROM sessions WHERE ended_at IS NULL AND started_at < DATETIME('now','-15 minutes') LIMIT 5`,
          )
          .all(),
      )
    for (const session of stale)
      issues.push({
        type: 'stuck_session',
        message: `Session ${session.session_id.slice(0, 8)} running since ${session.started_at}`,
      })
    const errorCount = CountRowSchema.parse(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM otel_events WHERE event_name='api_error' AND timestamp > DATETIME('now','-5 minutes')`,
        )
        .get(),
    ).n
    if (errorCount >= 3)
      issues.push({
        type: 'api_errors',
        message: `${errorCount} API errors in the last 5 minutes`,
      })
    // P2: cache regression alert
    try {
      const cacheRows = z
        .array(CacheTrendRowSchema)
        .parse(
          db
            .prepare(
              `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE date >= DATE('now','-7 days','localtime') GROUP BY date ORDER BY date`,
            )
            .all(),
        )
      const cacheRates = cacheRows.map((day) => {
        const billable =
          (day.input ?? 0) + (day.cache_read ?? 0) + (day.cache_create ?? 0)
        return {
          rate: billable > 0 ? (day.cache_read ?? 0) / billable : 0,
          billable,
        }
      })
      const todayCacheRate = cacheRates[cacheRates.length - 1]
      if (
        todayCacheRate &&
        todayCacheRate.billable >= LOW_SAMPLE_BILLABLE_THRESHOLD
      ) {
        const trailingRates = cacheRates
          .slice(0, -1)
          .filter((entry) => entry.billable > 0)
          .map((entry) => entry.rate)
        const { deltaPp, severity } = classifyCacheRegression(
          trailingRates,
          todayCacheRate.rate,
        )
        if (severity === 'alert')
          issues.push({
            type: 'cache_regression',
            message: `Cache hit rate dropped ${Math.abs(deltaPp).toFixed(1)}pp below recent median`,
          })
        else if (severity === 'warn')
          issues.push({
            type: 'cache_regression',
            message: `Cache hit rate down ${Math.abs(deltaPp).toFixed(1)}pp vs recent median`,
          })
      }
    } catch {
      /* non-fatal */
    }
    return context.json({ issues, all_clear: issues.length === 0 }, 200)
  })

  app.openapi(getToolSequences, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range, 'ts')
    const rows = z
      .array(ToolSeqRowSchema)
      .parse(
        db
          .prepare(
            `SELECT session_id, tool_name FROM tool_calls WHERE ${dateFilter} ORDER BY session_id, ts`,
          )
          .all(),
      )

    const { transitions, thrashingSessions } = analyzeToolSequences(rows)

    return context.json(
      {
        transitions,
        thrashing_sessions: thrashingSessions,
        low_sample: rows.length < TOOLSEQ_LOW_SAMPLE_THRESHOLD,
      },
      200,
    )
  })

  app.openapi(getCacheRegression, (context) => {
    const windowParam = context.req.valid('query').window
    let days: number
    if (windowParam === '30d') days = 30
    else if (windowParam === '14d') days = 14
    else days = 7
    const cacheRows = z
      .array(CacheTrendRowSchema)
      .parse(
        db
          .prepare(
            `SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE date >= DATE('now','-${days} days','localtime') GROUP BY date ORDER BY date`,
          )
          .all(),
      )
    const rates = cacheRows.map((day) => {
      const billable =
        (day.input ?? 0) + (day.cache_read ?? 0) + (day.cache_create ?? 0)
      return {
        date: day.date,
        rate: billable > 0 ? (day.cache_read ?? 0) / billable : 0,
        billable,
      }
    })
    const today = rates[rates.length - 1]
    const today_rate = today?.rate ?? 0
    const today_billable = today?.billable ?? 0
    const trailingRates = rates
      .slice(0, -1)
      .filter((entry) => entry.billable > 0)
      .map((entry) => entry.rate)
    const {
      median: trailing_median,
      deltaPp: delta_pct,
      severity,
    } = classifyCacheRegression(trailingRates, today_rate)
    // regression_start_date: first day whose rate fell below the warn band
    // (trailing median minus the warn threshold, expressed as a rate)
    let regression_start_date: string | null = null
    if (severity !== 'ok') {
      const threshold = trailing_median + CACHE_REGRESSION_WARN_PP / 100
      for (const entry of rates) {
        if (entry.billable > 0 && entry.rate < threshold) {
          regression_start_date = entry.date
          break
        }
      }
    }
    return context.json(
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

  app.openapi(getCostByOutcome, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range, 'started_at')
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
      const row = OutcomeBucketRowSchema.parse(
        db
          .prepare(
            `SELECT COUNT(*) AS session_count, COALESCE(SUM(cost_usd),0) AS total_cost FROM sessions WHERE ${where} AND ${dateFilter}`,
          )
          .get(),
      )
      const costs = z
        .array(CostUsdRowSchema)
        .parse(
          db
            .prepare(
              `SELECT cost_usd FROM sessions WHERE ${where} AND ${dateFilter} AND cost_usd IS NOT NULL ORDER BY cost_usd`,
            )
            .all(),
        )
        .map((row) => row.cost_usd)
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
    const daily = z.array(CostByOutcomeDailyRowSchema).parse(
      db
        .prepare(`
      SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN COALESCE(cost_usd,0) ELSE 0 END) AS errored,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=1 THEN COALESCE(cost_usd,0) ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND stop_reason='max_tokens' THEN COALESCE(cost_usd,0) ELSE 0 END) AS truncated,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND ended_at IS NULL AND (stop_reason IS NULL OR stop_reason!='max_tokens') AND started_at < DATETIME('now','-1 hour') THEN COALESCE(cost_usd,0) ELSE 0 END) AS unfinished,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND ended_at IS NOT NULL AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN COALESCE(cost_usd,0) ELSE 0 END) AS ok
      FROM sessions WHERE ${dateFilter} GROUP BY date ORDER BY date
    `)
        .all(),
    )
    return context.json({ by_outcome, daily }, 200)
  })

  app.openapi(getDecisionLatency, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range, 'created_at')
    const latencies = z
      .array(LatencyRowSchema)
      .parse(
        db
          .prepare(
            `SELECT (JULIANDAY(answered_at) - JULIANDAY(created_at)) * 1440.0 AS lat_min FROM ops_decisions WHERE status='answered' AND answered_at IS NOT NULL AND ${dateFilter} ORDER BY lat_min`,
          )
          .all(),
      )
      .map((row) => row.lat_min)
    const count = latencies.length
    const p50_min =
      count > 0 ? (latencies[Math.floor(count * 0.5)] ?? null) : null
    const p95_min =
      count > 0
        ? (latencies[Math.min(Math.floor(count * 0.95), count - 1)] ?? null)
        : null
    const max_min = count > 0 ? (latencies[count - 1] ?? null) : null
    const pending_past_p95 =
      p95_min != null
        ? PendingCountRowSchema.parse(
            db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM ops_decisions WHERE status='pending' AND (JULIANDAY('now') - JULIANDAY(created_at)) * 1440.0 > ?`,
              )
              .get(p95_min),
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
    const histogram = BUCKETS.map(([bucket, lowerEdge, upperEdge]) => ({
      bucket,
      count: latencies.filter(
        (latencyMinutes) =>
          latencyMinutes >= lowerEdge &&
          (upperEdge === Infinity ? true : latencyMinutes < upperEdge),
      ).length,
    }))
    return context.json(
      {
        p50_min,
        p95_min,
        max_min,
        pending_past_p95,
        histogram,
        low_sample: count < 5,
      },
      200,
    )
  })

  app.openapi(getCompactionCliff, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range)
    const tcDf = dateFilterFor(range, 'tc.ts')
    const result = z.array(CompactionCliffRowSchema).parse(
      db
        .prepare(`
      SELECT oe.session_id, s.title, COUNT(*) AS compaction_count, s.cost_usd, s.total_tokens,
        (SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = oe.session_id AND ${tcDf}) AS tool_count
      FROM otel_events oe LEFT JOIN sessions s ON s.session_id = oe.session_id
      WHERE oe.event_name='compaction' AND ${dateFilter}
      GROUP BY oe.session_id HAVING compaction_count >= 2
      ORDER BY compaction_count DESC LIMIT 20
    `)
        .all(),
    )
    const sessions = result.filter(
      (row): row is typeof row & { session_id: string } =>
        row.session_id !== null,
    )
    return context.json({ sessions, low_sample: sessions.length === 0 }, 200)
  })

  app.openapi(getEditMisses, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const dateFilter = dateFilterFor(range)
    const totals = EditMissesTotalsRowSchema.parse(
      db
        .prepare(
          `SELECT COUNT(*) AS total_edits, SUM(CASE WHEN tool_success=0 THEN 1 ELSE 0 END) AS failure_count FROM otel_events WHERE event_name='tool_result' AND tool_name IN ('Edit','MultiEdit') AND ${dateFilter}`,
        )
        .get(),
    )
    const total_edits = totals.total_edits ?? 0
    const failure_count = totals.failure_count ?? 0
    const daily = z.array(EditMissesDailyRowSchema).parse(
      db
        .prepare(`
      SELECT DATE(timestamp,'localtime') AS date,
        COUNT(*) AS total_edits,
        SUM(CASE WHEN tool_success=0 THEN 1 ELSE 0 END) AS failure_count
      FROM otel_events WHERE event_name='tool_result' AND tool_name IN ('Edit','MultiEdit') AND ${dateFilter}
      GROUP BY date ORDER BY date
    `)
        .all(),
    )
    const top_sessions = z.array(EditMissesSessionRowSchema).parse(
      db
        .prepare(`
      SELECT session_id, COUNT(*) AS failure_count FROM otel_events
      WHERE event_name='tool_result' AND tool_name IN ('Edit','MultiEdit') AND tool_success=0 AND ${dateFilter} AND session_id IS NOT NULL
      GROUP BY session_id ORDER BY failure_count DESC LIMIT 10
    `)
        .all(),
    )
    return context.json(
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
