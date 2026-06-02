import {
  AttentionIssueSchema,
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  CompactionCliffResponseSchema,
  CostByOutcomeResponseSchema,
  DecisionLatencyResponseSchema,
  ProductivityResponseSchema,
  AgentFanoutRowSchema,
  ApiErrorRowSchema,
  CacheTrendRowSchema,
  CompactionCliffRowSchema,
  CostByOutcomeDailyRowSchema,
  CostUsdRowSchema,
  EditDecisionRowSchema,
  EditMissesDailyRowSchema,
  EditMissesResponseSchema,
  EditMissesSessionRowSchema,
  EditMissesTotalsRowSchema,
  FiresRowSchema,
  HookActivityResponseSchema,
  LatencyRowSchema,
  MetricDailyRowSchema,
  MetricSumRowSchema,
  ObsByProjectRowSchema,
  OutcomeBucketRowSchema,
  PendingCountRowSchema,
  PressureDataSchema,
  RangePresetSchema,
  StaleSessionRowSchema,
  TokenUsageResponseSchema,
  ToolLatencyResponseSchema,
  ToolSeqRowSchema,
  ToolSequencesResponseSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { config } from '../config'
import { parseRange, rangeCutoffFor } from '../lib/daybucket'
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

// These routes feed `parseRange`, which handles the bounded presets only —
// so the accepted set is the core vocabulary minus `'all'`, derived via
// `.exclude` rather than re-listing the literals.
const RangeQuerySchema = z.object({
  range: RangePresetSchema.exclude(['all']).optional().default('7d'),
})

/**
 * GET /usage/tokens — daily token usage broken down by model and source, for
 * the observability page's token-usage chart.
 */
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

/**
 * GET /usage/cache — prompt-cache efficiency (hit rate) plus its daily trend
 * over the range. Powers the cache panel that tracks how much of the token
 * spend is being served from cache.
 */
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

/**
 * Query schema for {@link getToolLatency} — the standard range filter plus an
 * optional `cwd` so the panel can scope latency to a single project directory.
 */
const ToolLatencyQuerySchema = RangeQuerySchema.extend({
  cwd: z.string().optional(),
})

/**
 * GET /tools/latency — per-tool p50/p95/max latency and error rate, optionally
 * scoped to one cwd. Powers the tool-latency panel that flags slow or
 * frequently-failing tools.
 */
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
        'application/json': { schema: ToolLatencyResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /hooks/activity — daily hook-execution counts (by hook + plugin) plus
 * total fires and unique sessions, from `hook_*` OTEL events. Powers the panel
 * showing which Claude Code hooks fire and how often.
 */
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
          schema: HookActivityResponseSchema,
        },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /sessions/by-project — per-cwd rollup (session count, effective tokens,
 * tool count) for the observability page's project breakdown. Distinct from the
 * sessions router's own /by-project, which omits the tool_count column.
 */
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

/**
 * GET /tools/agent-fanout — sessions ranked by how many times they invoked the
 * Agent (subagent) tool. Surfaces sessions that fanned work out across many
 * subagents, a signal of heavy delegation.
 */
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

/**
 * GET /tools/edit-decisions — accept-rate for Edit/Write-class tools, derived
 * from `tool_decision` OTEL events grouped by tool. Surfaces how often the
 * operator (or auto-approve) accepts the agent's proposed file edits.
 */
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
          // Follow-up: adopt EditDecisionsResponseSchema (in @magpie/core)
          // once this handler filters out null `tool_name` and coerces
          // `decision` to the enum. The EditDecisionRow query result allows
          // nulls that the strict schema rejects, so tightening would surface
          // real handler-side bugs to fix separately.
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

/**
 * GET /activity/productivity — OTEL commit / PR / lines-of-code counters,
 * totalled over the range plus a daily breakdown. Powers the productivity
 * panel showing throughput trends.
 */
const getProductivity = createRoute({
  method: 'get',
  path: '/activity/productivity',
  tags: ['Observability'],
  summary: 'OTEL commit/PR/LOC counters',
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': { schema: ProductivityResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /system/pressure — point-in-time system-health snapshot (retry
 * exhaustions, compaction count, recent API errors). Powers the dashboard's
 * pressure gauge; takes no range param because it's a fixed recent window.
 */
const getPressure = createRoute({
  method: 'get',
  path: '/system/pressure',
  tags: ['Observability'],
  summary: 'Retry exhaustion, compactions, recent API errors',
  responses: {
    200: {
      content: {
        'application/json': { schema: PressureDataSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /attention — aggregated alert feed (stuck sessions, API-error bursts,
 * cache regressions) for the dashboard's attention widget. Returns `all_clear`
 * when nothing currently needs a human's eyes.
 */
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

/**
 * GET /tools/sequences — tool n-gram transition counts plus a thrash-detection
 * list (sessions that bounced repeatedly between the same tools). Helps the
 * operator spot agents stuck in unproductive tool loops.
 */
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

/**
 * GET /usage/cache/regression — today's prompt-cache hit rate vs the trailing
 * median over the chosen window, with a severity classification. Surfaces a
 * dropping cache hit rate (a cost regression) before it shows up on the bill.
 */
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

/**
 * GET /sessions/cost-by-outcome — session cost (USD) bucketed by terminal
 * outcome (ok / errored / rate_limited / truncated / unfinished). Shows the
 * operator how much spend lands in failed vs successful sessions.
 */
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

/**
 * GET /decisions/latency — distribution of how long human-in-the-loop
 * decisions sat before being answered (p50/p95/max + histogram). Tells the
 * operator whether the approval queue is keeping up with agent requests.
 */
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

/**
 * GET /sessions/compaction-cliff — sessions that compacted 2+ times in the
 * range. Repeated compactions signal a session pushed past the context window;
 * the panel surfaces them so the operator can spot work that should be split.
 */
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

/**
 * GET /tools/edit-misses — Edit/MultiEdit failure rate from `tool_result`
 * events where `tool_success=0`. Powers the observability panel that flags
 * how often the agent's edits don't apply cleanly (stale string, missing file).
 */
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

/**
 * All these queries build SQL conditionally (date filter, cwd join, etc) so
 * they keep raw SQL and parse results through Zod row schemas. Not a fit for
 * defineQuery's static-SQL constraint.
 */
// Query-layer row schemas for this router now live in `@magpie/core`
// (`core/schemas/observability.ts`) and are imported above — all aggregate /
// joined-projection result rows with no row-table to derive from.

/**
 * HTTP route group powering the dashboard's observability page — token
 * usage, cache efficiency, tool latency, sequence/regression panels.
 * Mounted before sessionsRouter so its specific paths
 * (e.g. `/sessions/cost-by-outcome`) aren't shadowed by the `/sessions/:id`
 * catch-all.
 */
export function observabilityRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  // Shared NULL-guarded date filter — handles every range preset including
  // 'all'-equivalent (both cutoffs null = no filter). Each query specifies
  // which column the filter applies to via a clause snippet below.
  const cutoffParamsSchema = z.object({
    offset_days: z.number().int().nullable(),
    hours_window: z.number().int().nullable(),
  })
  function cutoffParamsFor(
    range: ReturnType<typeof parseRange>,
  ): z.infer<typeof cutoffParamsSchema> {
    const cutoff = rangeCutoffFor(range)
    return {
      offset_days: cutoff.offsetDays,
      hours_window: cutoff.hoursWindow,
    }
  }
  /**
   * Standard NULL-guarded filter against a `timestamp`-like column. Both
   * the day-precision and rolling-24h variants compute their cutoff inside
   * SQLite (via `'now'` + `'localtime'`) so the comparison stays in the same
   * timezone as the column being compared.
   */
  function dateClause(column: string): string {
    return `($offset_days IS NULL OR DATE(${column}, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime')) AND ($hours_window IS NULL OR ${column} >= DATETIME('now', '-' || $hours_window || ' hours'))`
  }

  const listHookActivityDaily = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: FiresRowSchema,
    sql: `SELECT REPLACE(event_name, 'hook_', '') AS hook_name,
                 plugin_name,
                 DATE(timestamp,'localtime') AS date,
                 COUNT(*) AS fires
          FROM otel_events
          WHERE event_name LIKE 'hook_%'
            AND ${dateClause('timestamp')}
          GROUP BY hook_name, plugin_name, date
          ORDER BY date`,
  })

  const countUniqueHookSessions = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: z.object({ count: z.number().int() }),
    sql: `SELECT COUNT(DISTINCT session_id) AS count
          FROM otel_events
          WHERE event_name LIKE 'hook_%'
            AND session_id IS NOT NULL
            AND ${dateClause('timestamp')}`,
  })

  const listObsByProject = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: ObsByProjectRowSchema,
    sql: `SELECT cwd,
                 COUNT(*) AS session_count,
                 SUM(effective_tokens) AS effective_tokens,
                 SUM((SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = s.session_id)) AS tool_count
          FROM sessions s
          WHERE cwd IS NOT NULL AND ${dateClause('started_at')}
          GROUP BY cwd
          ORDER BY effective_tokens DESC LIMIT 20`,
  })

  const listAgentFanout = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: AgentFanoutRowSchema,
    sql: `SELECT tc.session_id, s.title, COUNT(*) AS agent_calls
          FROM tool_calls tc
          JOIN sessions s ON s.session_id = tc.session_id
          WHERE tc.tool_name='Agent' AND ${dateClause('tc.timestamp')}
          GROUP BY tc.session_id
          ORDER BY agent_calls DESC LIMIT 20`,
  })

  const listEditDecisions = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: EditDecisionRowSchema,
    sql: `SELECT tool_name, decision, COUNT(*) AS count
          FROM otel_events
          WHERE event_name='tool_decision'
            AND tool_name IN ('Edit','MultiEdit','Write','NotebookEdit')
            AND ${dateClause('timestamp')}
          GROUP BY tool_name, decision`,
  })

  const sumProductivityMetric = defineQuery({
    db,
    params: cutoffParamsSchema.extend({ metric_name: z.string() }),
    result: MetricSumRowSchema,
    sql: `SELECT SUM(value) AS total
          FROM otel_metrics
          WHERE metric_name = $metric_name
            AND ${dateClause('timestamp')}`,
  })

  const listProductivityDaily = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: MetricDailyRowSchema,
    sql: `SELECT DATE(timestamp,'localtime') AS date,
                 metric_name,
                 SUM(value) AS total
          FROM otel_metrics
          WHERE metric_name IN (
            'claude_code.commit.count',
            'claude_code.pull_request.count',
            'claude_code.lines_of_code.count'
          )
            AND ${dateClause('timestamp')}
          GROUP BY date, metric_name
          ORDER BY date`,
  })

  const countRetryExhausted = defineQuery({
    db,
    params: z.object({ max_retries: z.number().int() }),
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS count FROM otel_events
          WHERE event_name='api_request'
            AND attempt_count >= $max_retries
            AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`,
  })

  const countCompactionEvents = defineQuery({
    db,
    params: z.object({}),
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS count FROM otel_events
          WHERE event_name='compaction'
            AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`,
  })

  const listRecentApiErrors = defineQuery({
    db,
    params: z.object({}),
    result: ApiErrorRowSchema,
    sql: `SELECT event_name, tool_name,
                 CASE WHEN error_message = 'claude_code.' || event_name THEN NULL ELSE error_message END AS error_message,
                 status_code, attempt_count, timestamp, model, speed, session_id
          FROM otel_events
          WHERE event_name='api_error'
            AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')
          ORDER BY timestamp DESC LIMIT 10`,
  })

  const listStaleSessions = defineQuery({
    db,
    params: z.object({}),
    result: StaleSessionRowSchema,
    sql: `SELECT session_id, started_at FROM sessions
          WHERE ended_at IS NULL
            AND started_at < DATETIME('now','-15 minutes')
          LIMIT 5`,
  })

  const countRecentApiErrors = defineQuery({
    db,
    params: z.object({}),
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS count FROM otel_events
          WHERE event_name='api_error'
            AND timestamp > DATETIME('now','-5 minutes')`,
  })

  const listCacheTrendDays = defineQuery({
    db,
    params: z.object({ days: z.number().int() }),
    result: CacheTrendRowSchema,
    sql: `SELECT date,
                 SUM(input_tokens) AS input,
                 SUM(cache_read_tokens) AS cache_read,
                 SUM(cache_create_tokens) AS cache_create
          FROM token_usage
          WHERE date >= DATE('now', '-' || $days || ' days', 'localtime')
          GROUP BY date ORDER BY date`,
  })

  const listToolSequences = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: ToolSeqRowSchema,
    sql: `SELECT session_id, tool_name
          FROM tool_calls
          WHERE ${dateClause('timestamp')}
          ORDER BY session_id, timestamp`,
  })

  // Cost-by-outcome buckets are pre-defined so each outcome maps to a
  // dedicated handle. Per-outcome SQL is static — no `${where}` interpolation.
  const COST_BY_OUTCOME_WHERE = {
    errored: 'error_count > 0',
    rate_limited: 'error_count = 0 AND rate_limit_hit = 1',
    truncated:
      "error_count = 0 AND rate_limit_hit = 0 AND stop_reason = 'max_tokens'",
    unfinished:
      "error_count = 0 AND rate_limit_hit = 0 AND ended_at IS NULL AND (stop_reason IS NULL OR stop_reason != 'max_tokens') AND started_at < DATETIME('now','-1 hour')",
    ok: "error_count = 0 AND rate_limit_hit = 0 AND ended_at IS NOT NULL AND (stop_reason IS NULL OR stop_reason != 'max_tokens')",
  } as const

  type Outcome = keyof typeof COST_BY_OUTCOME_WHERE
  const OUTCOME_LABELS = Object.keys(COST_BY_OUTCOME_WHERE) as Outcome[]

  const outcomeBucketByOutcome: Record<
    Outcome,
    {
      bucket: ReturnType<
        typeof defineQuery<
          typeof cutoffParamsSchema,
          typeof OutcomeBucketRowSchema
        >
      >
      costs: ReturnType<
        typeof defineQuery<typeof cutoffParamsSchema, typeof CostUsdRowSchema>
      >
    }
  > = OUTCOME_LABELS.reduce(
    (accumulator, outcome) => {
      const where = COST_BY_OUTCOME_WHERE[outcome]
      accumulator[outcome] = {
        bucket: defineQuery({
          db,
          params: cutoffParamsSchema,
          result: OutcomeBucketRowSchema,
          sql: `SELECT COUNT(*) AS session_count, COALESCE(SUM(cost_usd),0) AS total_cost
                FROM sessions
                WHERE ${where} AND ${dateClause('started_at')}`,
        }),
        costs: defineQuery({
          db,
          params: cutoffParamsSchema,
          result: CostUsdRowSchema,
          sql: `SELECT cost_usd FROM sessions
                WHERE ${where} AND cost_usd IS NOT NULL AND ${dateClause('started_at')}
                ORDER BY cost_usd`,
        }),
      }
      return accumulator
    },
    {} as Record<
      Outcome,
      {
        bucket: ReturnType<
          typeof defineQuery<
            typeof cutoffParamsSchema,
            typeof OutcomeBucketRowSchema
          >
        >
        costs: ReturnType<
          typeof defineQuery<typeof cutoffParamsSchema, typeof CostUsdRowSchema>
        >
      }
    >,
  )

  const listCostByOutcomeDaily = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: CostByOutcomeDailyRowSchema,
    sql: `SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN COALESCE(cost_usd,0) ELSE 0 END) AS errored,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=1 THEN COALESCE(cost_usd,0) ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND stop_reason='max_tokens' THEN COALESCE(cost_usd,0) ELSE 0 END) AS truncated,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND ended_at IS NULL AND (stop_reason IS NULL OR stop_reason!='max_tokens') AND started_at < DATETIME('now','-1 hour') THEN COALESCE(cost_usd,0) ELSE 0 END) AS unfinished,
        SUM(CASE WHEN error_count=0 AND rate_limit_hit=0 AND ended_at IS NOT NULL AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN COALESCE(cost_usd,0) ELSE 0 END) AS ok
      FROM sessions WHERE ${dateClause('started_at')}
      GROUP BY date ORDER BY date`,
  })

  const listDecisionLatencies = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: LatencyRowSchema,
    sql: `SELECT (JULIANDAY(answered_at) - JULIANDAY(created_at)) * 1440.0 AS latency_minutes
          FROM ops_decisions
          WHERE status='answered' AND answered_at IS NOT NULL
            AND ${dateClause('created_at')}
          ORDER BY latency_minutes`,
  })

  const countPendingPastP95 = defineQuery({
    db,
    params: z.object({ p95_min: z.number() }),
    result: PendingCountRowSchema,
    sql: `SELECT COUNT(*) AS pending_count FROM ops_decisions
          WHERE status='pending'
            AND (JULIANDAY('now') - JULIANDAY(created_at)) * 1440.0 > $p95_min`,
  })

  const listCompactionCliff = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: CompactionCliffRowSchema,
    sql: `SELECT oe.session_id, s.title, COUNT(*) AS compaction_count, s.cost_usd, s.total_tokens,
            (SELECT COUNT(*) FROM tool_calls tc
             WHERE tc.session_id = oe.session_id
               AND ($offset_days IS NULL OR DATE(tc.timestamp, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
               AND ($hours_window IS NULL OR tc.timestamp >= DATETIME('now', '-' || $hours_window || ' hours'))
            ) AS tool_count
          FROM otel_events oe
          LEFT JOIN sessions s ON s.session_id = oe.session_id
          WHERE oe.event_name='compaction' AND ${dateClause('oe.timestamp')}
          GROUP BY oe.session_id HAVING compaction_count >= 2
          ORDER BY compaction_count DESC LIMIT 20`,
  })

  const sumEditMissesTotals = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: EditMissesTotalsRowSchema,
    sql: `SELECT COUNT(*) AS total_edits,
                 SUM(CASE WHEN tool_success=0 THEN 1 ELSE 0 END) AS failure_count
          FROM otel_events
          WHERE event_name='tool_result'
            AND tool_name IN ('Edit','MultiEdit')
            AND ${dateClause('timestamp')}`,
  })

  const listEditMissesDaily = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: EditMissesDailyRowSchema,
    sql: `SELECT DATE(timestamp,'localtime') AS date,
                 COUNT(*) AS total_edits,
                 SUM(CASE WHEN tool_success=0 THEN 1 ELSE 0 END) AS failure_count
          FROM otel_events
          WHERE event_name='tool_result'
            AND tool_name IN ('Edit','MultiEdit')
            AND ${dateClause('timestamp')}
          GROUP BY date ORDER BY date`,
  })

  const listEditMissesTopSessions = defineQuery({
    db,
    params: cutoffParamsSchema,
    result: EditMissesSessionRowSchema,
    sql: `SELECT session_id, COUNT(*) AS failure_count FROM otel_events
          WHERE event_name='tool_result'
            AND tool_name IN ('Edit','MultiEdit')
            AND tool_success=0
            AND session_id IS NOT NULL
            AND ${dateClause('timestamp')}
          GROUP BY session_id ORDER BY failure_count DESC LIMIT 10`,
  })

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
    const params = cutoffParamsFor(range)
    const daily = listHookActivityDaily.all(params)
    const totalFires = daily.reduce((sum, row) => sum + row.fires, 0)
    const uniqueSessions = countUniqueHookSessions.one(params)?.count ?? 0
    return context.json({ totalFires, uniqueSessions, daily }, 200)
  })

  app.openapi(getByProject, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const projects = listObsByProject.all(cutoffParamsFor(range))
    return context.json({ projects }, 200)
  })

  app.openapi(getAgentFanout, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const sessions = listAgentFanout.all(cutoffParamsFor(range))
    return context.json({ sessions }, 200)
  })

  app.openapi(getEditDecisions, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const by_tool = listEditDecisions.all(cutoffParamsFor(range))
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
    const params = cutoffParamsFor(range)
    const metrics = [
      'claude_code.commit.count',
      'claude_code.pull_request.count',
      'claude_code.lines_of_code.count',
    ]
    const totals: Record<string, number> = {}
    for (const metric of metrics) {
      const row = sumProductivityMetric.one({
        ...params,
        metric_name: metric,
      })
      totals[metric] = row?.total ?? 0
    }
    // Coalesce each grouped row's total to 0 — the shared MetricDailyRowSchema
    // types `total` as nullable, but the productivity daily contract is
    // non-null (a day-bucket with no metric is 0, not absent).
    const daily = listProductivityDaily.all(params).map((row) => ({
      date: row.date,
      metric_name: row.metric_name,
      total: row.total ?? 0,
    }))
    return context.json({ totals, daily }, 200)
  })

  app.openapi(getPressure, (context) => {
    const maxRetries = config.claudeCodeMaxRetries
    const exhausted =
      countRetryExhausted.one({ max_retries: maxRetries })?.count ?? 0
    const compactions = countCompactionEvents.one({})?.count ?? 0
    const recent_api_errors = listRecentApiErrors.all({})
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
    const stale = listStaleSessions.all({})
    for (const session of stale)
      issues.push({
        type: 'stuck_session',
        message: `Session ${session.session_id.slice(0, 8)} running since ${session.started_at}`,
      })
    const errorCount = countRecentApiErrors.one({})?.count ?? 0
    if (errorCount >= 3)
      issues.push({
        type: 'api_errors',
        message: `${errorCount} API errors in the last 5 minutes`,
      })
    // P2: cache regression alert
    try {
      const cacheRows = listCacheTrendDays.all({ days: 7 })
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
          .filter((dayRate) => dayRate.billable > 0)
          .map((dayRate) => dayRate.rate)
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
    const rows = listToolSequences.all(cutoffParamsFor(range))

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
    const cacheRows = listCacheTrendDays.all({ days })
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
      .filter((dayRate) => dayRate.billable > 0)
      .map((dayRate) => dayRate.rate)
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
    const params = cutoffParamsFor(range)
    const by_outcome = OUTCOME_LABELS.map((outcome) => {
      const handles = outcomeBucketByOutcome[outcome]
      const row = handles.bucket.one(params) ?? {
        session_count: 0,
        total_cost: 0,
      }
      const costs = handles.costs.all(params).map((cost) => cost.cost_usd)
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
    const daily = listCostByOutcomeDaily.all(params)
    return context.json({ by_outcome, daily }, 200)
  })

  app.openapi(getDecisionLatency, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const latencies = listDecisionLatencies
      .all(cutoffParamsFor(range))
      .map((row) => row.latency_minutes)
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
        ? (countPendingPastP95.one({ p95_min })?.pending_count ?? 0)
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
    const result = listCompactionCliff.all(cutoffParamsFor(range))
    const sessions = result.filter(
      (row): row is typeof row & { session_id: string } =>
        row.session_id !== null,
    )
    return context.json({ sessions, low_sample: sessions.length === 0 }, 200)
  })

  app.openapi(getEditMisses, (context) => {
    const range = parseRange(context.req.valid('query').range)
    const params = cutoffParamsFor(range)
    const totals = sumEditMissesTotals.one(params) ?? {
      total_edits: 0,
      failure_count: 0,
    }
    const total_edits = totals.total_edits ?? 0
    const failure_count = totals.failure_count ?? 0
    const daily = listEditMissesDaily.all(params)
    const top_sessions = listEditMissesTopSessions.all(params)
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
