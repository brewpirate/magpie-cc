import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import {
  ErrorSchema,
  TokensByModelResponseSchema,
  TokensByProjectResponseSchema,
  TokensByToolResponseSchema,
  TokensCacheLeverageResponseSchema,
  TokensPromptDistributionResponseSchema,
  TokensSessionsResponseSchema,
  TokensSortSchema,
  TokensSummaryResponseSchema,
  TokensTimelineResponseSchema,
} from '@helios/core'
import {
  bucketExpr,
  buildDateFilter,
  parseRangeQuery,
  type ResolvedRange,
} from '../lib/date-range-filter'
import { CountRowSchema } from '../lib/queries/common'

// Row schemas for the dynamic-SQL query results. Each query in this router
// builds SQL conditionally (cwd join, range filter, sort column) so they
// can't be expressed as static defineQuery handles — we keep raw SQL and
// validate the shape at the boundary via Zod parse.
const TimelinePointRowSchema = z.object({
  ts: z.string(),
  input: z.number(),
  output: z.number(),
  cache_read: z.number(),
  cache_create: z.number(),
  cost_usd: z.number().nullable(),
})

const PeakBurnRowSchema = z.object({
  bucket: z.string(),
  toks: z.number(),
})

const PromptLengthRowSchema = z.object({ n: z.number() })

// SUM over NOT NULL token columns within a GROUP that has rows is non-null;
// the by-* queries have GROUP BY clauses that exclude empty groups, so we can
// type these as non-null at the boundary even though SQLite's SUM returns
// null on truly-empty inputs.
const ByModelRowSchema = z.object({
  model: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  avg_output_density: z.number().nullable(),
})

const TokensByProjectRowSchema = z.object({
  cwd: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
})

const SessionsItemRowSchema = z.object({
  session_id: z.string(),
  title: z.string().nullable(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  started_at: z.iso.datetime().nullable(),
  error_count: z.number().nullable(),
  stop_reason: z.string().nullable(),
  output_tokens: z.number().nullable(),
  cache_read_tokens: z.number().nullable(),
  cache_create_tokens: z.number().nullable(),
  compaction_count: z.number().nullable(),
})

const ByToolRowSchema = z.object({
  tool_name: z.string(),
  call_count: z.number().int(),
  total_input_tokens: z.number(),
  avg_input_tokens: z.number().nullable(),
})

const ToolValueRowSchema = z.object({
  tool_name: z.string(),
  v: z.number(),
})

// Common query schema shared by every endpoint on this router.
// Flat object (not ZodIntersection) so hono/zod-openapi accepts it as RouteParameter.
const TokensQuerySchema = z.object({
  range: z.enum(['today', '24h', '7d', '30d']).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  cwd: z.string().optional(),
})

/**
 * Window-validation input — the time-window subset of {@link TokensQuerySchema} shared
 * by every tokens query variant (`ByProjectQuerySchema`, `SessionsQuerySchema`, …). Derived from
 * the schema rather than hand-written so it tracks the canonical query shape.
 */
type WindowQuery = Pick<
  z.infer<typeof TokensQuerySchema>,
  'range' | 'from' | 'to'
>

// Cross-field validation that can't live in the route schema (ZodEffects not
// accepted by hono/zod-openapi RouteParameter). Call at the top of each handler.
function validateWindow(query: WindowQuery): string | null {
  if ((query.from && !query.to) || (query.to && !query.from))
    return 'from and to must be provided together'
  if (query.range && (query.from || query.to))
    return 'use range OR from/to, not both'
  if (query.from && query.to && Date.parse(query.from) >= Date.parse(query.to))
    return 'from must be earlier than to'
  return null
}

const getTimeline = createRoute({
  method: 'get',
  path: '/tokens/timeline',
  tags: ['Tokens'],
  summary:
    'Token usage bucketed by time. Auto-picks hourly buckets for windows ≤7d (+60s slack), daily for longer. Hourly bucket reads otel_events (per-prompt rows); daily bucket reads sessions (rolled up at session-end — totals across the boundary will not match exactly, see the page footer).',
  request: { query: TokensQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensTimelineResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const getPromptDistribution = createRoute({
  method: 'get',
  path: '/tokens/prompt-distribution',
  tags: ['Tokens'],
  summary:
    'Distribution of per-prompt input sizes from otel_events.prompt_length. p95 surfaces silent killers like an MCP tool stuffing 80k tokens into every prompt. Requires OTEL_LOG_TOOL_DETAILS=1 to populate prompt_length — low_sample=true when n<50.',
  request: { query: TokensQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensPromptDistributionResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const getByModel = createRoute({
  method: 'get',
  path: '/tokens/by-model',
  tags: ['Tokens'],
  summary:
    'Per-model token + cost totals over the window. Sourced from sessions.',
  request: { query: TokensQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensByModelResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

// by-project intentionally does NOT accept ?cwd — filtering by a single cwd
// would always yield a one-row response, which is useless. The page hides
// this panel when a cwd filter is active.
const ByProjectQuerySchema = TokensQuerySchema.omit({ cwd: true })

const getByProject = createRoute({
  method: 'get',
  path: '/tokens/by-project',
  tags: ['Tokens'],
  summary:
    "Per-project token + cost totals over the window. Top 10 cwds by effective tokens, plus an 'other' rollup. Sourced from sessions. Does not accept a cwd filter — filtering by one cwd would yield a single row.",
  request: { query: ByProjectQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensByProjectResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const getByTool = createRoute({
  method: 'get',
  path: '/tokens/by-tool',
  tags: ['Tokens'],
  summary:
    'Per-tool input token attribution over the window. Shows which tools inflate prompts most — call count, total input tokens, p50/p95. Requires OTEL_LOG_TOOL_DETAILS=1. Top 20 tools by total input tokens.',
  request: { query: TokensQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensByToolResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const getCacheLeverage = createRoute({
  method: 'get',
  path: '/tokens/cache-leverage',
  tags: ['Tokens'],
  summary:
    'Cache hit-rate trend + cache_create spike timestamps. hit_rate = cache_read / (cache_read + input) per bucket; null when the bucket has no input/read traffic at all. Spike = bucket whose cache_create exceeds 3× the trailing median of the previous 12 buckets (gated at <12 prior positive buckets to avoid noise).',
  request: { query: TokensQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensCacheLeverageResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const SessionsQuerySchema = TokensQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  offset: z.coerce.number().int().min(0).optional().default(0),
  sort: TokensSortSchema.optional().default('effective'),
})

const getSessions = createRoute({
  method: 'get',
  path: '/tokens/sessions',
  tags: ['Tokens'],
  summary:
    'Top sessions in the window, ordered by effective_tokens by default. Server-side sortable via ?sort= so paginated rows reflect the true ordering, not just the visible page.',
  request: { query: SessionsQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensSessionsResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const getSummary = createRoute({
  method: 'get',
  path: '/tokens/summary',
  tags: ['Tokens'],
  summary:
    'KPI strip values for the window. effective_tokens matches sessions.effective_tokens semantics: input + output + cache_create — cache_read is excluded entirely. cache_read_share is the fraction of total_tokens served from cache (NOT a cost-savings number — cache_read still bills at ~10%, which shows up in cost_usd). peak_burn_rate is the max 5-minute average; window_minutes is fixed at 5 so the UI can render honest units.',
  request: { query: TokensQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: TokensSummaryResponseSchema,
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid query parameters',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

// Build the timeline points. Sub-day → otel_events (with optional cwd JOIN);
// daily → sessions grouped by DATE(started_at). Both produce the same shape.
function queryTimeline(
  db: Database,
  window: ResolvedRange,
  cwd: string | undefined,
): Array<{
  ts: string
  input: number
  output: number
  cache_read: number
  cache_create: number
  cost_usd: number | null
}> {
  if (window.bucket === 'hour') {
    const bucketExpression = bucketExpr({
      column: 'e.timestamp',
      bucket: 'hour',
    })
    const windowFilter = buildDateFilter({
      column: 'e.timestamp',
      range: window,
    })
    const join = cwd ? 'JOIN sessions s USING (session_id)' : ''
    const cwdClause = cwd ? 'AND s.cwd = ?' : ''
    const sql = `
      SELECT ${bucketExpression} AS ts,
        COALESCE(SUM(e.input_tokens),0) AS input,
        COALESCE(SUM(e.output_tokens),0) AS output,
        COALESCE(SUM(e.cache_read_tokens),0) AS cache_read,
        COALESCE(SUM(e.cache_create_tokens),0) AS cache_create,
        SUM(e.cost_usd) AS cost_usd
      FROM otel_events e
      ${join}
      WHERE ${windowFilter.clause}
        ${cwdClause}
      GROUP BY ts
      ORDER BY ts
    `
    const binds = cwd ? [...windowFilter.bindings, cwd] : windowFilter.bindings
    return z.array(TimelinePointRowSchema).parse(db.prepare(sql).all(...binds))
  }
  // daily branch — sessions
  const bucketExpression = bucketExpr({ column: 'started_at', bucket: 'day' })
  const windowFilter = buildDateFilter({ column: 'started_at', range: window })
  const cwdClause = cwd ? 'AND cwd = ?' : ''
  const sql = `
    SELECT ${bucketExpression} AS ts,
      COALESCE(SUM(input_tokens),0) AS input,
      COALESCE(SUM(output_tokens),0) AS output,
      COALESCE(SUM(cache_read_tokens),0) AS cache_read,
      COALESCE(SUM(cache_create_tokens),0) AS cache_create,
      SUM(cost_usd) AS cost_usd
    FROM sessions
    WHERE ${windowFilter.clause}
      ${cwdClause}
    GROUP BY ts
    ORDER BY ts
  `
  const binds = cwd ? [...windowFilter.bindings, cwd] : windowFilter.bindings
  return z.array(TimelinePointRowSchema).parse(db.prepare(sql).all(...binds))
}

const PEAK_BURN_WINDOW_MIN = 5

// Below this many prompts in the window, percentiles are too noisy to plot
// confidently — empirically, p95 swings >10% with one new sample at n<50.
const LOW_SAMPLE_THRESHOLD = 50

// Cap by-project response so a long tail of single-touch cwds doesn't
// overflow the chart. Surplus rows are summed into "other".
const TOP_N_PROJECTS = 10

// Peak burn rate over the window: max(input+output) per 5-minute bucket on
// otel_events. Always reads otel_events regardless of window size — the daily
// branch can't measure sub-hour bursts anyway. Returns null if no events.
//
// IMPORTANT: tok_per_min is the AVERAGE over a 5-minute bucket, not an
// instantaneous rate. A single-event bucket that fired in the last second
// will divide its tokens across the full 5 minutes — under-reporting the
// instantaneous rate. window_minutes is exposed so the UI can label units
// honestly ("5-min avg") instead of pretending it's per-minute precision.
function queryPeakBurn(
  db: Database,
  window: ResolvedRange,
  cwd: string | undefined,
): { tok_per_min: number; window_minutes: number; ts: string } | null {
  const windowFilter = buildDateFilter({ column: 'e.timestamp', range: window })
  const join = cwd ? 'JOIN sessions s USING (session_id)' : ''
  const cwdClause = cwd ? 'AND s.cwd = ?' : ''
  // Bucket boundary: round down to nearest 5-minute mark in localtime.
  // Both the format and the offset operate in localtime via the 'localtime'
  // modifier — applied before the '-N minutes' subtraction.
  const sql = `
    SELECT strftime('%Y-%m-%d %H:%M', e.timestamp, 'localtime',
             '-' || (CAST(strftime('%M', e.timestamp, 'localtime') AS INTEGER) % 5) || ' minutes'
           ) AS bucket,
      COALESCE(SUM(e.input_tokens),0) + COALESCE(SUM(e.output_tokens),0) AS toks
    FROM otel_events e
    ${join}
    WHERE ${windowFilter.clause}
      ${cwdClause}
    GROUP BY bucket
    ORDER BY toks DESC
    LIMIT 1
  `
  const binds = cwd ? [...windowFilter.bindings, cwd] : windowFilter.bindings
  const raw = db.prepare(sql).get(...binds)
  if (!raw) return null
  const row = PeakBurnRowSchema.parse(raw)
  if (row.toks === 0) return null
  return {
    tok_per_min: Math.round(row.toks / PEAK_BURN_WINDOW_MIN),
    window_minutes: PEAK_BURN_WINDOW_MIN,
    ts: row.bucket,
  }
}

export function tokensRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getTimeline, (context) => {
    const query = context.req.valid('query')
    const err = validateWindow(query)
    if (err) return context.json({ error: err }, 400)
    const window = parseRangeQuery(query)
    const otelPoints = queryTimeline(db, window, query.cwd)

    // Sessions fallback: if OTEL has no non-zero buckets in the hourly window,
    // use sessions grouped by hour instead. Sessions have coarser granularity
    // (one row per session, not per API call) so this label should be surfaced
    // in the UI. Only applicable to the hourly branch — the daily branch already
    // reads sessions.
    const hasOtelData =
      window.bucket !== 'hour' ||
      otelPoints.some((point) => point.input + point.output > 0)

    if (hasOtelData) {
      return context.json(
        {
          bucket: window.bucket,
          points: otelPoints,
          source: 'otel' as const,
        },
        200,
      )
    }

    // Sessions-based hourly fallback. Uses started_at for bucketing — tokens
    // are attributed to the session start hour, not the API call hour.
    const bucketExpression = bucketExpr({
      column: 'started_at',
      bucket: 'hour',
    })
    const windowFilter = buildDateFilter({
      column: 'started_at',
      range: window,
    })
    const cwdClause = query.cwd ? 'AND cwd = ?' : ''
    const binds = query.cwd
      ? [...windowFilter.bindings, query.cwd]
      : windowFilter.bindings
    const sessionPoints = z.array(TimelinePointRowSchema).parse(
      db
        .prepare(
          `SELECT ${bucketExpression} AS ts,
           COALESCE(SUM(input_tokens),0) AS input,
           COALESCE(SUM(output_tokens),0) AS output,
           COALESCE(SUM(cache_read_tokens),0) AS cache_read,
           COALESCE(SUM(cache_create_tokens),0) AS cache_create,
           SUM(cost_usd) AS cost_usd
         FROM sessions
         WHERE ${windowFilter.clause} ${cwdClause}
         GROUP BY ts
         ORDER BY ts`,
        )
        .all(...binds),
    )

    return context.json(
      {
        bucket: window.bucket,
        points: sessionPoints,
        source: 'sessions' as const,
      },
      200,
    )
  })

  app.openapi(getPromptDistribution, (context) => {
    const query = context.req.valid('query')
    const err = validateWindow(query)
    if (err) return context.json({ error: err }, 400)
    const window = parseRangeQuery(query)
    const windowFilter = buildDateFilter({
      column: 'e.timestamp',
      range: window,
    })
    const join = query.cwd ? 'JOIN sessions s USING (session_id)' : ''
    const cwdClause = query.cwd ? 'AND s.cwd = ?' : ''
    const binds = query.cwd
      ? [...windowFilter.bindings, query.cwd]
      : windowFilter.bindings
    const lengths = z
      .array(PromptLengthRowSchema)
      .parse(
        db
          .prepare(
            `SELECT prompt_length AS n FROM otel_events e
           ${join}
           WHERE prompt_length IS NOT NULL AND prompt_length > 0
             AND ${windowFilter.clause} ${cwdClause}
           ORDER BY prompt_length`,
          )
          .all(...binds),
      )
      .map((row) => row.n)
    const count = lengths.length
    // Nearest-rank percentile: index = ceil(p*n) - 1 for p in (0, 1]. Matches
    // the textbook definition — p=0.5 of [10, 20] returns 10, p=1.0 returns
    // the max. The previous Math.floor variant returned the max for p=0.5
    // when n=2 (drift from any standard p50).
    const pick = (fraction: number): number | null => {
      if (count === 0) return null
      const rank = Math.min(
        Math.max(Math.ceil(count * fraction) - 1, 0),
        count - 1,
      )
      return lengths[rank] ?? null
    }

    // Fixed log-bin boundaries — chosen so a "normal" prompt sits in the
    // middle bins and the silent-killer 80k+ MCP-stuffer lands in the top.
    const edges = [0, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]
    const histogram: Array<{
      bucket_lo: number
      bucket_hi: number
      count: number
    }> = []
    for (let i = 0; i < edges.length; i++) {
      const lowerEdge = edges[i] ?? 0
      const upperEdge =
        i + 1 < edges.length
          ? (edges[i + 1] ?? Number.POSITIVE_INFINITY)
          : Number.POSITIVE_INFINITY
      let bucketCount = 0
      for (const value of lengths) {
        if (value >= lowerEdge && value < upperEdge) bucketCount++
      }
      histogram.push({
        bucket_lo: lowerEdge,
        bucket_hi: i + 1 < edges.length ? upperEdge : -1, // -1 sentinel = open-ended
        count: bucketCount,
      })
    }
    return context.json(
      {
        n: count,
        // <50 is the threshold below which percentiles are too noisy to plot
        // confidently. Picked empirically — under 50 prompts in a window,
        // p95 swings >10% with one new sample.
        low_sample: count < LOW_SAMPLE_THRESHOLD,
        p50: pick(0.5),
        p95: pick(0.95),
        max: count === 0 ? null : (lengths[count - 1] ?? null),
        histogram,
      },
      200,
    )
  })

  app.openapi(getByModel, (context) => {
    const query = context.req.valid('query')
    const window = parseRangeQuery(query)
    const windowFilter = buildDateFilter({
      column: 'started_at',
      range: window,
    })
    const cwdClause = query.cwd ? 'AND cwd = ?' : ''
    const binds = query.cwd
      ? [...windowFilter.bindings, query.cwd]
      : windowFilter.bindings
    const rows = z.array(ByModelRowSchema).parse(
      db
        .prepare(
          `SELECT COALESCE(model, 'unknown') AS model,
           SUM(total_tokens) AS tokens,
           SUM(effective_tokens) AS effective_tokens,
           SUM(cost_usd) AS cost_usd,
           AVG(CASE WHEN total_tokens > 0 THEN CAST(output_tokens AS REAL) / total_tokens ELSE NULL END) AS avg_output_density
         FROM sessions
         WHERE ${windowFilter.clause} ${cwdClause}
         GROUP BY model
         ORDER BY effective_tokens DESC NULLS LAST`,
        )
        .all(...binds),
    )
    const totalEff = rows.reduce(
      (sum, row) => sum + (row.effective_tokens ?? 0),
      0,
    )
    const models = rows.map((row) => ({
      ...row,
      share: totalEff > 0 ? (row.effective_tokens ?? 0) / totalEff : 0,
    }))
    return context.json({ models }, 200)
  })

  app.openapi(getByProject, (context) => {
    const query = context.req.valid('query')
    const window = parseRangeQuery(query)
    const windowFilter = buildDateFilter({
      column: 'started_at',
      range: window,
    })
    // by-project ignores its own cwd filter (would always return one row).
    // The page's cwd filter is for cross-panel filtering, not for narrowing
    // this panel.
    const rows = z.array(TokensByProjectRowSchema).parse(
      db
        .prepare(
          `SELECT COALESCE(cwd, '(no cwd)') AS cwd,
           SUM(total_tokens) AS tokens,
           SUM(effective_tokens) AS effective_tokens,
           SUM(cost_usd) AS cost_usd
         FROM sessions
         WHERE ${windowFilter.clause}
         GROUP BY cwd
         ORDER BY effective_tokens DESC NULLS LAST`,
        )
        .all(...windowFilter.bindings),
    )
    const totalEff = rows.reduce(
      (accumulator, row) => accumulator + (row.effective_tokens ?? 0),
      0,
    )
    // Cap at TOP_N_PROJECTS so a long tail of single-touch cwds doesn't
    // overflow the chart. Surplus rows are summed into "other" below.
    const top = rows.slice(0, TOP_N_PROJECTS)
    const rest = rows.slice(TOP_N_PROJECTS)
    const projects = top.map((row) => ({
      ...row,
      share: totalEff > 0 ? (row.effective_tokens ?? 0) / totalEff : 0,
    }))
    if (rest.length > 0) {
      const other = rest.reduce(
        (accumulator, row) => ({
          tokens: accumulator.tokens + (row.tokens ?? 0),
          effective_tokens:
            accumulator.effective_tokens + (row.effective_tokens ?? 0),
          cost_usd:
            row.cost_usd != null
              ? (accumulator.cost_usd ?? 0) + row.cost_usd
              : accumulator.cost_usd,
        }),
        { tokens: 0, effective_tokens: 0, cost_usd: null as number | null },
      )
      projects.push({
        cwd: 'other',
        tokens: other.tokens,
        effective_tokens: other.effective_tokens,
        cost_usd: other.cost_usd,
        share: totalEff > 0 ? other.effective_tokens / totalEff : 0,
      })
    }
    return context.json({ projects }, 200)
  })

  app.openapi(getCacheLeverage, (context) => {
    const query = context.req.valid('query')
    const window = parseRangeQuery(query)
    const points = queryTimeline(db, window, query.cwd).map((point) => {
      const billable = point.input + point.cache_read + point.cache_create
      const hitDenom = point.cache_read + point.input
      // hit_rate is undefined when a bucket has no input AND no cache_read —
      // a zero-traffic period. Returning 0 conflates "we tried and missed"
      // with "we didn't try." Null lets the chart skip the point.
      return {
        ts: point.ts,
        hit_rate: hitDenom > 0 ? point.cache_read / hitDenom : null,
        billable,
        cache_create: point.cache_create,
      }
    })
    // Spike detection: trailing median over the previous TRAILING_K buckets.
    // For each point, look back at the K immediately-prior buckets; if at
    // least TRAILING_MIN of them are positive, take their median. Flag the
    // current bucket if its cache_create exceeds 3× that local median.
    //
    // True rolling (vs. a single global median) catches a spike that's
    // anomalous against local context, even when the window contains
    // multiple background levels (e.g. a ramp followed by steady-state).
    const TRAILING_K = 12
    const TRAILING_MIN = 5
    const SPIKE_FACTOR = 3
    const spikes: Array<{ ts: string; cache_create_tokens: number }> = []
    for (let i = 0; i < points.length; i++) {
      const point = points[i]
      if (!point) continue
      const currentCreate = point.cache_create
      if (currentCreate <= 0) continue
      const priorPositives: number[] = []
      for (let j = Math.max(0, i - TRAILING_K); j < i; j++) {
        const priorPoint = points[j]
        if (priorPoint && priorPoint.cache_create > 0)
          priorPositives.push(priorPoint.cache_create)
      }
      if (priorPositives.length < TRAILING_MIN) continue
      priorPositives.sort((first, second) => first - second)
      const median = priorPositives[Math.floor(priorPositives.length / 2)] ?? 0
      if (currentCreate > SPIKE_FACTOR * median) {
        spikes.push({ ts: point.ts, cache_create_tokens: currentCreate })
      }
    }
    return context.json(
      {
        bucket: window.bucket,
        points: points.map(({ ts: timestamp, hit_rate, billable }) => ({
          ts: timestamp,
          hit_rate,
          billable,
        })),
        create_spikes: spikes,
      },
      200,
    )
  })

  app.openapi(getSessions, (context) => {
    const query = context.req.valid('query')
    const window = parseRangeQuery(query)
    const windowFilter = buildDateFilter({
      column: 'started_at',
      range: window,
    })
    const cwdClause = query.cwd ? 'AND cwd = ?' : ''
    let orderCol: string
    if (query.sort === 'tokens') orderCol = 'total_tokens'
    else if (query.sort === 'cost') orderCol = 'cost_usd'
    else if (query.sort === 'started_at') orderCol = 'started_at'
    else orderCol = 'effective_tokens'
    const itemsBinds = query.cwd
      ? [...windowFilter.bindings, query.cwd]
      : windowFilter.bindings
    const items = z.array(SessionsItemRowSchema).parse(
      db
        .prepare(
          `SELECT session_id, title, cwd, model, total_tokens, effective_tokens, cost_usd, started_at,
                error_count, stop_reason, output_tokens, cache_read_tokens, cache_create_tokens,
                (SELECT COUNT(*) FROM otel_events oe
                 WHERE oe.session_id = s.session_id
                   AND oe.event_name = 'compaction') AS compaction_count
         FROM sessions s
         WHERE ${windowFilter.clause} ${cwdClause}
         ORDER BY ${orderCol} DESC NULLS LAST
         LIMIT ? OFFSET ?`,
        )
        .all(...itemsBinds, query.limit, query.offset),
    )
    const total = CountRowSchema.parse(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM sessions WHERE ${windowFilter.clause} ${cwdClause}`,
        )
        .get(...itemsBinds),
    ).n
    return context.json({ items, total }, 200)
  })

  app.openapi(getByTool, (context) => {
    const query = context.req.valid('query')
    const err = validateWindow(query)
    if (err) return context.json({ error: err }, 400)
    const window = parseRangeQuery(query)
    const windowFilter = buildDateFilter({
      column: 'e.timestamp',
      range: window,
    })
    const join = query.cwd ? 'JOIN sessions s USING (session_id)' : ''
    const cwdClause = query.cwd ? 'AND s.cwd = ?' : ''
    const binds = query.cwd
      ? [...windowFilter.bindings, query.cwd]
      : windowFilter.bindings
    // Aggregate call count and total input tokens per tool. Rows with NULL
    // input_tokens are included in call_count but not in the average.
    const rows = z.array(ByToolRowSchema).parse(
      db
        .prepare(
          `SELECT e.tool_name,
           COUNT(*) AS call_count,
           COALESCE(SUM(e.input_tokens), 0) AS total_input_tokens,
           AVG(e.input_tokens) AS avg_input_tokens
         FROM otel_events e
         ${join}
         WHERE e.tool_name IS NOT NULL
           AND ${windowFilter.clause} ${cwdClause}
         GROUP BY e.tool_name
         ORDER BY total_input_tokens DESC
         LIMIT 20`,
        )
        .all(...binds),
    )
    if (rows.length === 0) return context.json({ tools: [] }, 200)

    // Single query for all tool percentile values — one round-trip instead of
    // one per tool. Results arrive pre-sorted (tool_name, v) so grouping in JS
    // is a linear scan with no extra sort.
    const allValues = z.array(ToolValueRowSchema).parse(
      db
        .prepare(
          `SELECT e.tool_name, e.input_tokens AS v
         FROM otel_events e
         ${join}
         WHERE e.tool_name IN (${rows.map(() => '?').join(',')})
           AND e.input_tokens IS NOT NULL
           AND ${windowFilter.clause} ${cwdClause}
         ORDER BY e.tool_name, v`,
        )
        .all(...rows.map((row) => row.tool_name), ...binds),
    )

    const valuesByTool = new Map<string, number[]>()
    for (const { tool_name, v: value } of allValues) {
      const existing = valuesByTool.get(tool_name)
      if (existing) {
        existing.push(value)
      } else {
        valuesByTool.set(tool_name, [value])
      }
    }

    const pickPercentile = (
      values: number[],
      percentile: number,
    ): number | null => {
      if (values.length === 0) return null
      const rank = Math.min(
        Math.max(Math.ceil(values.length * percentile) - 1, 0),
        values.length - 1,
      )
      return values[rank] ?? null
    }

    const tools = rows.map((row) => {
      const values = valuesByTool.get(row.tool_name) ?? []
      return {
        ...row,
        p50_input_tokens: pickPercentile(values, 0.5),
        p95_input_tokens: pickPercentile(values, 0.95),
      }
    })
    return context.json({ tools }, 200)
  })

  app.openapi(getSummary, (context) => {
    const query = context.req.valid('query')
    const window = parseRangeQuery(query)
    const points = queryTimeline(db, window, query.cwd)
    let input = 0,
      output = 0,
      cacheRead = 0,
      cacheCreate = 0,
      cost = 0
    for (const point of points) {
      input += point.input ?? 0
      output += point.output ?? 0
      cacheRead += point.cache_read ?? 0
      cacheCreate += point.cache_create ?? 0
      cost += point.cost_usd ?? 0
    }
    const total = input + output + cacheRead + cacheCreate
    const effective = input + output + cacheCreate
    // cache_read_share = cache_read / total. NOT cost savings — cache_read
    // still bills at ~10%, and that 10% surfaces in cost_usd. This number is
    // honest about what it measures: the fraction of tokens served from
    // cache. The previous "savings_pct" framing was misleading.
    const cacheReadShare = total > 0 ? cacheRead / total : null
    const peak = queryPeakBurn(db, window, query.cwd)

    // Previous period: same width shifted back by windowSeconds. Only computed
    // for bounded ranges (fromIso/toIso non-null). The 'all' preset returns
    // null for previous_period since there is no prior equivalent window.
    let previousPeriod = null
    if (
      window.fromIso !== null &&
      window.toIso !== null &&
      window.windowSeconds > 0
    ) {
      const prevToMs = Date.parse(window.fromIso)
      const prevFromMs = prevToMs - window.windowSeconds * 1000
      const prevRange: ResolvedRange = {
        fromIso: new Date(prevFromMs).toISOString(),
        toIso: window.fromIso,
        bucket: window.bucket,
        windowSeconds: window.windowSeconds,
      }
      const prevPoints = queryTimeline(db, prevRange, query.cwd)
      let prevInput = 0,
        prevOutput = 0,
        prevCacheRead = 0,
        prevCacheCreate = 0,
        prevCost = 0
      for (const point of prevPoints) {
        prevInput += point.input ?? 0
        prevOutput += point.output ?? 0
        prevCacheRead += point.cache_read ?? 0
        prevCacheCreate += point.cache_create ?? 0
        prevCost += point.cost_usd ?? 0
      }
      const prevTotal = prevInput + prevOutput + prevCacheRead + prevCacheCreate
      const prevEffective = prevInput + prevOutput + prevCacheCreate
      const prevCacheReadShare =
        prevTotal > 0 ? prevCacheRead / prevTotal : null
      previousPeriod = {
        total_tokens: prevTotal,
        effective_tokens: prevEffective,
        cache_read_share: prevCacheReadShare,
        cost_usd: prevCost,
      }
    }

    return context.json(
      {
        total_tokens: total,
        effective_tokens: effective,
        cache_read_share: cacheReadShare,
        cost_usd: cost,
        peak_burn_rate: peak,
        previous_period: previousPeriod,
      },
      200,
    )
  })

  return app
}
