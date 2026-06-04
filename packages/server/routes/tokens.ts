import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import {
  ErrorSchema,
  TokensByModelQueryRowSchema,
  TokensByModelResponseSchema,
  TokensByProjectQueryRowSchema,
  TokensByProjectResponseSchema,
  TokensByToolQueryRowSchema,
  TokensByToolResponseSchema,
  TokensCacheLeverageResponseSchema,
  TokensPeakBurnRowSchema,
  TokensPromptDistributionResponseSchema,
  TokensPromptLengthRowSchema,
  TokensSessionRowSchema,
  TokensSessionsResponseSchema,
  TokensSortSchema,
  TokensSummaryResponseSchema,
  TokensTimelinePointSchema,
  TokensTimelineResponseSchema,
  TokensToolValueRowSchema,
} from '@magpie/core'
import { defineDynamicQuery, defineQuery, type SqliteAdapter } from 'zqlite'
import { attributedAccountForTimestamp } from '../lib/accounts/sql-fragments'
import { parseRangeQuery, type ResolvedRange } from '../lib/date-range-filter'
import { CountRowSchema } from '../lib/queries/common'

// Query-layer row schemas for this router now live in `@magpie/core`
// (`core/schemas/tokens.ts`) — the by-* raw rows derive from the response row
// schemas via `.omit`, the timeline/session rows reuse the existing core
// schemas, and the standalone aggregates (peak-burn, prompt-length, tool-value)
// are exported there too. Imported above. defineQuery parses rows at the DB
// boundary; per-shape SQL variants share one result schema.

/**
 * Common query schema shared by every endpoint on this router.
 * Flat object (not ZodIntersection) so hono/zod-openapi accepts it as RouteParameter.
 */
const TokensQuerySchema = z.object({
  range: z.enum(['today', '24h', '7d', '30d']).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  cwd: z.string().optional(),
  // Account-facet filter (issue #306, Phase 4). Restricts every aggregate
  // on this router to rows whose `accountAtTime(row.timestamp)` matches.
  // Omit for the all-accounts view.
  account_id: z.string().optional(),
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

/**
 * Cross-field validation that can't live in the route schema (ZodEffects not
 * accepted by hono/zod-openapi RouteParameter). Call at the top of each handler.
 */
function validateWindow(query: WindowQuery): string | null {
  if ((query.from && !query.to) || (query.to && !query.from))
    return 'from and to must be provided together'
  if (query.range && (query.from || query.to))
    return 'use range OR from/to, not both'
  if (query.from && query.to && Date.parse(query.from) >= Date.parse(query.to))
    return 'from must be earlier than to'
  return null
}

/**
 * Resolved token window: the parsed {@link ResolvedRange} plus the
 * account-facet filter every aggregate on this router needs. `ok: false`
 * carries the window-validation message the handler turns into a 400.
 */
type TokenWindow =
  | { ok: true; window: ResolvedRange; accountId: string | null }
  | { ok: false; error: string }

/**
 * Validate-and-parse the shared query preamble every tokens handler ran
 * inline. Replaces the four-line block copy-pasted into each handler:
 * {@link validateWindow} + the 400 guard + {@link parseRangeQuery} + the
 * `account_id ?? null` normalisation. Returns plain data (not a
 * `context.json` response) so each handler keeps its own typed 400 and the
 * per-route success shape hono/zod-openapi checks.
 *
 * @param query - The validated query params from `context.req.valid('query')`.
 */
function parseTokenWindowOrError(
  query: z.infer<typeof TokensQuerySchema>,
): TokenWindow {
  const error = validateWindow(query)
  if (error) return { ok: false, error }
  return {
    ok: true,
    window: parseRangeQuery(query),
    accountId: query.account_id ?? null,
  }
}

/** GET /tokens/timeline — token usage over the window, bucketed hourly (≤7d) or daily, for the Tokens page's main chart. Falls back to sessions data when OTEL has no events in the window. */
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

/** GET /tokens/prompt-distribution — histogram + p50/p95 of per-prompt input sizes, surfacing tools that silently stuff huge prompts. Needs OTEL_LOG_TOOL_DETAILS=1; flags low_sample under 50 prompts. */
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

/** GET /tokens/by-model — per-model token + cost totals over the window (with each model's share), for the Tokens page's by-model breakdown. Sourced from sessions. */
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

/**
 * by-project intentionally does NOT accept ?cwd — filtering by a single cwd
 * would always yield a one-row response, which is useless. The page hides
 * this panel when a cwd filter is active.
 */
const ByProjectQuerySchema = TokensQuerySchema.omit({ cwd: true })

/** GET /tokens/by-project — per-cwd token + cost totals (top 10 plus an "other" rollup) for the by-project breakdown. Ignores any cwd filter by design — one cwd would be a single row. */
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

/** GET /tokens/by-tool — per-tool input-token attribution (call count, total, p50/p95) over the window, showing which tools inflate prompts most. Top 20; needs OTEL_LOG_TOOL_DETAILS=1. */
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

/** GET /tokens/cache-leverage — cache hit-rate trend plus flagged cache_create spike timestamps (a bucket exceeding 3× the trailing local median), for diagnosing cache thrash. */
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

/** Query shape for `/tokens/sessions` — the common window params plus pagination (limit/offset) and a server-side sort key (defaults to effective tokens). */
const SessionsQuerySchema = TokensQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  offset: z.coerce.number().int().min(0).optional().default(0),
  sort: TokensSortSchema.optional().default('effective'),
})

/** GET /tokens/sessions — paginated top sessions in the window, server-side sortable so the rows reflect the true ordering rather than only the visible page. */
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

/** GET /tokens/summary — KPI-strip values for the window (effective tokens, cache-read share, peak 5-min burn rate, cost) plus a previous-period comparison for bounded ranges. */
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

/**
 * Shared param shapes for the date-range queries. Range filtering uses
 * NULL-guard params instead of dynamic SQL fragments — the `'all'` preset
 * passes both nulls and the predicates short-circuit to true.
 */
const DateRangeParamsSchema = z.object({
  from_iso: z.string().nullable(),
  to_iso: z.string().nullable(),
  // Account-facet filter (issue #306, Phase 4) — null short-circuits the
  // correlated subquery from `attributedAccountForTimestamp` so the
  // all-accounts path stays index-friendly and doesn't pay a per-row cost.
  account_id: z.string().nullable(),
})

/** Date-range params plus a required `cwd` — used by the JOIN-on-sessions query variants that can't NULL-guard the cwd filter. */
const DateRangeWithCwdParamsSchema = DateRangeParamsSchema.extend({
  cwd: z.string(),
})

/** Bucket width (minutes) for peak-burn measurement; the reported rate is the max tokens-per-this-window average, exposed so the UI can label units honestly. */
const PEAK_BURN_WINDOW_MIN = 5

/**
 * Below this many prompts in the window, percentiles are too noisy to plot
 * confidently — empirically, p95 swings >10% with one new sample at n<50.
 */
const LOW_SAMPLE_THRESHOLD = 50

/**
 * Cap by-project response so a long tail of single-touch cwds doesn't
 * overflow the chart. Surplus rows are summed into "other".
 */
const TOP_N_PROJECTS = 10

/**
 * HTTP route group powering the dashboard's Tokens page — timeline, summary,
 * per-session / per-model / per-tool / per-project breakdowns, cache leverage,
 * prompt distribution. Backed primarily by `otel_events` for hourly windows
 * and `sessions` for daily aggregates.
 */
export function tokensRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  // ─── queryTimeline handles ────────────────────────────────────────────
  // 4 SQL shapes: (hour|day) × (cwd|no-cwd). The hour branch reads
  // otel_events (with optional JOIN sessions for the cwd filter); the day
  // branch reads sessions. Can't NULL-guard the JOIN, so cwd-vs-no-cwd is
  // a per-shape handle for the hour branch. The day branch has no JOIN,
  // so its cwd uses NULL-guard.
  const TIMELINE_HOUR_PROJECTION = `
    COALESCE(SUM(e.input_tokens),0) AS input,
    COALESCE(SUM(e.output_tokens),0) AS output,
    COALESCE(SUM(e.cache_read_tokens),0) AS cache_read,
    COALESCE(SUM(e.cache_create_tokens),0) AS cache_create,
    SUM(e.cost_usd) AS cost_usd
  `

  const findTimelineHourNoCwd = defineQuery({
    db,
    params: DateRangeParamsSchema,
    result: TokensTimelinePointSchema,
    sql: `SELECT strftime('%Y-%m-%d %H:00', e.timestamp, 'localtime') AS bucketStart,
            ${TIMELINE_HOUR_PROJECTION}
          FROM otel_events e
          WHERE ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND ${attributedAccountForTimestamp('e.timestamp')}
          GROUP BY bucketStart
          ORDER BY bucketStart`,
  })

  const findTimelineHourWithCwd = defineQuery({
    db,
    params: DateRangeWithCwdParamsSchema,
    result: TokensTimelinePointSchema,
    sql: `SELECT strftime('%Y-%m-%d %H:00', e.timestamp, 'localtime') AS bucketStart,
            ${TIMELINE_HOUR_PROJECTION}
          FROM otel_events e
          JOIN sessions s USING (session_id)
          WHERE ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND s.cwd = $cwd
            AND ${attributedAccountForTimestamp('e.timestamp')}
          GROUP BY bucketStart
          ORDER BY bucketStart`,
  })

  // Day branch: no JOIN, so cwd uses NULL-guard for a single handle.
  const findTimelineDay = defineQuery({
    db,
    params: DateRangeParamsSchema.extend({ cwd: z.string().nullable() }),
    result: TokensTimelinePointSchema,
    sql: `SELECT DATE(started_at, 'localtime') AS bucketStart,
            COALESCE(SUM(input_tokens),0) AS input,
            COALESCE(SUM(output_tokens),0) AS output,
            COALESCE(SUM(cache_read_tokens),0) AS cache_read,
            COALESCE(SUM(cache_create_tokens),0) AS cache_create,
            SUM(cost_usd) AS cost_usd
          FROM sessions
          WHERE ($from_iso IS NULL OR started_at >= $from_iso)
            AND ($to_iso IS NULL OR started_at <= $to_iso)
            AND ($cwd IS NULL OR cwd = $cwd)
            AND ${attributedAccountForTimestamp('started_at')}
          GROUP BY bucketStart
          ORDER BY bucketStart`,
  })

  // Helper bundling the 3-handle lookup behind the original queryTimeline
  // shape. `accountId` arrives from the route's account-facet param (issue
  // #306, Phase 4) — passed through as `account_id` and short-circuited
  // when null by the shared `attributedAccountForTimestamp` predicate.
  function queryTimeline(opts: {
    window: ResolvedRange
    cwd: string | undefined
    accountId: string | null
  }): z.infer<typeof TokensTimelinePointSchema>[] {
    const { window, cwd, accountId } = opts
    if (window.bucket === 'hour') {
      return cwd
        ? findTimelineHourWithCwd.all({
            from_iso: window.fromIso,
            to_iso: window.toIso,
            cwd,
            account_id: accountId,
          })
        : findTimelineHourNoCwd.all({
            from_iso: window.fromIso,
            to_iso: window.toIso,
            account_id: accountId,
          })
    }
    return findTimelineDay.all({
      from_iso: window.fromIso,
      to_iso: window.toIso,
      cwd: cwd ?? null,
      account_id: accountId,
    })
  }

  // ─── queryPeakBurn handles ───────────────────────────────────────────
  // Peak burn rate over the window: max(input+output) per 5-minute bucket on
  // otel_events. Always reads otel_events regardless of window size — the
  // daily branch can't measure sub-hour bursts anyway. Returns null if no
  // events.
  //
  // IMPORTANT: tok_per_min is the AVERAGE over a 5-minute bucket, not an
  // instantaneous rate. A single-event bucket that fired in the last second
  // will divide its tokens across the full 5 minutes — under-reporting the
  // instantaneous rate. window_minutes is exposed so the UI can label units
  // honestly ("5-min avg") instead of pretending it's per-minute precision.
  //
  // Bucket boundary: round down to nearest 5-minute mark in localtime. Both
  // the format and the offset operate in localtime via the 'localtime'
  // modifier — applied before the '-N minutes' subtraction.
  const PEAK_BURN_BUCKET_EXPR = `
    strftime('%Y-%m-%d %H:%M', e.timestamp, 'localtime',
      '-' || (CAST(strftime('%M', e.timestamp, 'localtime') AS INTEGER) % 5) || ' minutes'
    )
  `
  const PEAK_BURN_PROJECTION =
    'COALESCE(SUM(e.input_tokens),0) + COALESCE(SUM(e.output_tokens),0) AS total_tokens'

  const findPeakBurnNoCwd = defineQuery({
    db,
    params: DateRangeParamsSchema,
    result: TokensPeakBurnRowSchema,
    sql: `SELECT ${PEAK_BURN_BUCKET_EXPR} AS bucket, ${PEAK_BURN_PROJECTION}
          FROM otel_events e
          WHERE ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND ${attributedAccountForTimestamp('e.timestamp')}
          GROUP BY bucket
          ORDER BY total_tokens DESC
          LIMIT 1`,
  })

  const findPeakBurnWithCwd = defineQuery({
    db,
    params: DateRangeWithCwdParamsSchema,
    result: TokensPeakBurnRowSchema,
    sql: `SELECT ${PEAK_BURN_BUCKET_EXPR} AS bucket, ${PEAK_BURN_PROJECTION}
          FROM otel_events e
          JOIN sessions s USING (session_id)
          WHERE ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND s.cwd = $cwd
            AND ${attributedAccountForTimestamp('e.timestamp')}
          GROUP BY bucket
          ORDER BY total_tokens DESC
          LIMIT 1`,
  })

  function queryPeakBurn(opts: {
    window: ResolvedRange
    cwd: string | undefined
    accountId: string | null
  }): {
    tok_per_min: number
    window_minutes: number
    bucketStart: string
  } | null {
    const { window, cwd, accountId } = opts
    const row = cwd
      ? findPeakBurnWithCwd.one({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          cwd,
          account_id: accountId,
        })
      : findPeakBurnNoCwd.one({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          account_id: accountId,
        })
    if (!row || row.total_tokens === 0) return null
    return {
      tok_per_min: Math.round(row.total_tokens / PEAK_BURN_WINDOW_MIN),
      window_minutes: PEAK_BURN_WINDOW_MIN,
      bucketStart: row.bucket,
    }
  }

  // ─── sessions-based hourly fallback (getTimeline) ────────────────────
  // Used when otel_events has no non-zero buckets in the hourly window.
  // No JOIN, so cwd uses NULL-guard.
  const findTimelineHourFromSessions = defineQuery({
    db,
    params: DateRangeParamsSchema.extend({ cwd: z.string().nullable() }),
    result: TokensTimelinePointSchema,
    sql: `SELECT strftime('%Y-%m-%d %H:00', started_at, 'localtime') AS bucketStart,
            COALESCE(SUM(input_tokens),0) AS input,
            COALESCE(SUM(output_tokens),0) AS output,
            COALESCE(SUM(cache_read_tokens),0) AS cache_read,
            COALESCE(SUM(cache_create_tokens),0) AS cache_create,
            SUM(cost_usd) AS cost_usd
          FROM sessions
          WHERE ($from_iso IS NULL OR started_at >= $from_iso)
            AND ($to_iso IS NULL OR started_at <= $to_iso)
            AND ($cwd IS NULL OR cwd = $cwd)
            AND ${attributedAccountForTimestamp('started_at')}
          GROUP BY bucketStart
          ORDER BY bucketStart`,
  })

  // ─── prompt-length distribution (getPromptDistribution) ──────────────
  const findPromptLengthsNoCwd = defineQuery({
    db,
    params: DateRangeParamsSchema,
    result: TokensPromptLengthRowSchema,
    sql: `SELECT prompt_length AS length FROM otel_events e
          WHERE prompt_length IS NOT NULL AND prompt_length > 0
            AND ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND ${attributedAccountForTimestamp('e.timestamp')}
          ORDER BY prompt_length`,
  })

  const findPromptLengthsWithCwd = defineQuery({
    db,
    params: DateRangeWithCwdParamsSchema,
    result: TokensPromptLengthRowSchema,
    sql: `SELECT prompt_length AS length FROM otel_events e
          JOIN sessions s USING (session_id)
          WHERE prompt_length IS NOT NULL AND prompt_length > 0
            AND ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND s.cwd = $cwd
            AND ${attributedAccountForTimestamp('e.timestamp')}
          ORDER BY prompt_length`,
  })

  // ─── by-model aggregate (getByModel) ─────────────────────────────────
  // No JOIN — cwd uses NULL-guard for a single handle.
  const findTokensByModel = defineQuery({
    db,
    params: DateRangeParamsSchema.extend({ cwd: z.string().nullable() }),
    result: TokensByModelQueryRowSchema,
    sql: `SELECT COALESCE(model, 'unknown') AS model,
            SUM(total_tokens) AS tokens,
            SUM(effective_tokens) AS effective_tokens,
            SUM(cost_usd) AS cost_usd,
            AVG(CASE WHEN total_tokens > 0 THEN CAST(output_tokens AS REAL) / total_tokens ELSE NULL END) AS avg_output_density
          FROM sessions
          WHERE ($from_iso IS NULL OR started_at >= $from_iso)
            AND ($to_iso IS NULL OR started_at <= $to_iso)
            AND ($cwd IS NULL OR cwd = $cwd)
            AND ${attributedAccountForTimestamp('started_at')}
          GROUP BY model
          ORDER BY effective_tokens DESC NULLS LAST`,
  })

  // ─── by-project aggregate (getByProject) ─────────────────────────────
  // No cwd filter (project endpoint ignores its own cwd input by design).
  const findTokensByProject = defineQuery({
    db,
    params: DateRangeParamsSchema,
    result: TokensByProjectQueryRowSchema,
    sql: `SELECT COALESCE(cwd, '(no cwd)') AS cwd,
            SUM(total_tokens) AS tokens,
            SUM(effective_tokens) AS effective_tokens,
            SUM(cost_usd) AS cost_usd
          FROM sessions
          WHERE ($from_iso IS NULL OR started_at >= $from_iso)
            AND ($to_iso IS NULL OR started_at <= $to_iso)
            AND ${attributedAccountForTimestamp('started_at')}
          GROUP BY cwd
          ORDER BY effective_tokens DESC NULLS LAST`,
  })

  // ─── sessions list + count (getSessions) ──────────────────────────────
  // Previously: 4 hand-rolled handles (one per ORDER BY column) wrapping the
  // same WHERE clause via the `$x IS NULL OR col = $x` SQL idiom. Now a single
  // `defineDynamicQuery` handle composes the WHERE + ORDER BY shape per call;
  // inactive predicates are omitted from the SQL entirely (index-friendly).
  //
  // LIMIT / OFFSET ride on the ORDER BY entries because SQLite requires them
  // to follow ORDER BY, and the dynamic primitive currently exposes only the
  // ORDER BY tail. Extending the primitive with a separate pagination slot is
  // a future follow-up if a second list endpoint adopts the same pattern.
  const SessionsListParamsSchema = DateRangeParamsSchema.extend({
    cwd: z.string().nullable(),
    limit: z.number().int(),
    offset: z.number().int(),
  })

  const SESSIONS_LIST_PROJECTION = `
    session_id, title, cwd, model, total_tokens, effective_tokens, cost_usd, started_at,
    error_count, stop_reason, output_tokens, cache_read_tokens, cache_create_tokens,
    (SELECT COUNT(*) FROM otel_events oe
     WHERE oe.session_id = s.session_id
       AND oe.event_name = 'compaction') AS compaction_count
  `

  const SESSIONS_LIST_PAGINATION_TAIL =
    'DESC NULLS LAST LIMIT $limit OFFSET $offset'

  const listSessions = defineDynamicQuery({
    db,
    params: SessionsListParamsSchema,
    result: TokensSessionRowSchema,
    sql: `SELECT ${SESSIONS_LIST_PROJECTION} FROM sessions s`,
    where: {
      from: 'started_at >= $from_iso',
      to: 'started_at <= $to_iso',
      cwd: 'cwd = $cwd',
      // Account-facet predicate (issue #306, Phase 4). Activated only when
      // the caller passes `where: [..., 'account']` — keeps the prepared
      // statement free of the correlated subquery on the all-accounts path
      // so SQLite's planner picks index-friendly shapes for the common
      // case.
      account: `(SELECT account_id FROM account_switches
                 WHERE switched_at <= s.started_at
                 ORDER BY switched_at DESC LIMIT 1) = $account_id`,
    },
    order: {
      tokens: `total_tokens ${SESSIONS_LIST_PAGINATION_TAIL}`,
      cost: `cost_usd ${SESSIONS_LIST_PAGINATION_TAIL}`,
      started_at: `started_at ${SESSIONS_LIST_PAGINATION_TAIL}`,
      effective_tokens: `effective_tokens ${SESSIONS_LIST_PAGINATION_TAIL}`,
    },
  })

  const countSessions = defineQuery({
    db,
    params: DateRangeParamsSchema.extend({ cwd: z.string().nullable() }),
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS count FROM sessions
          WHERE ($from_iso IS NULL OR started_at >= $from_iso)
            AND ($to_iso IS NULL OR started_at <= $to_iso)
            AND ($cwd IS NULL OR cwd = $cwd)
            AND ${attributedAccountForTimestamp('started_at')}`,
  })

  // ─── by-tool aggregate + percentile values (getByTool) ────────────────
  // Two queries each have 2 cwd shapes (JOIN vs no-JOIN). The second
  // (percentile values) also filters by an IN-list of tool names — passed
  // as a JSON array string and expanded via SQLite's `json_each`.
  const findTokensByToolNoCwd = defineQuery({
    db,
    params: DateRangeParamsSchema,
    result: TokensByToolQueryRowSchema,
    sql: `SELECT e.tool_name,
            COUNT(*) AS call_count,
            COALESCE(SUM(e.input_tokens), 0) AS total_input_tokens,
            AVG(e.input_tokens) AS avg_input_tokens
          FROM otel_events e
          WHERE e.tool_name IS NOT NULL
            AND ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND ${attributedAccountForTimestamp('e.timestamp')}
          GROUP BY e.tool_name
          ORDER BY total_input_tokens DESC
          LIMIT 20`,
  })

  const findTokensByToolWithCwd = defineQuery({
    db,
    params: DateRangeWithCwdParamsSchema,
    result: TokensByToolQueryRowSchema,
    sql: `SELECT e.tool_name,
            COUNT(*) AS call_count,
            COALESCE(SUM(e.input_tokens), 0) AS total_input_tokens,
            AVG(e.input_tokens) AS avg_input_tokens
          FROM otel_events e
          JOIN sessions s USING (session_id)
          WHERE e.tool_name IS NOT NULL
            AND ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND s.cwd = $cwd
            AND ${attributedAccountForTimestamp('e.timestamp')}
          GROUP BY e.tool_name
          ORDER BY total_input_tokens DESC
          LIMIT 20`,
  })

  // tool_names_json is a JSON-encoded array of strings. `json_each` flattens
  // it into a virtual table that's queryable with IN — no dynamic SQL
  // needed, just a parameter-driven set. Same parameter shape across both
  // cwd variants.
  const ToolValuesParamsSchema = DateRangeParamsSchema.extend({
    tool_names_json: z.string(),
  })
  const ToolValuesWithCwdParamsSchema = ToolValuesParamsSchema.extend({
    cwd: z.string(),
  })

  // The `AS input_tokens` alias on `e.input_tokens` looks self-referential but
  // is load-bearing: the with-cwd variant JOINs `sessions`, and a bare
  // `ORDER BY input_tokens` is then an ambiguous-column error. Aliasing the
  // projection to an explicit output name lets ORDER BY resolve unambiguously.
  // Keep it on both variants for symmetry. Do not "simplify" it away.
  const findToolValuesNoCwd = defineQuery({
    db,
    params: ToolValuesParamsSchema,
    result: TokensToolValueRowSchema,
    sql: `SELECT e.tool_name, e.input_tokens AS input_tokens
          FROM otel_events e
          WHERE e.tool_name IN (SELECT value FROM json_each($tool_names_json))
            AND e.input_tokens IS NOT NULL
            AND ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND ${attributedAccountForTimestamp('e.timestamp')}
          ORDER BY e.tool_name, input_tokens`,
  })

  const findToolValuesWithCwd = defineQuery({
    db,
    params: ToolValuesWithCwdParamsSchema,
    result: TokensToolValueRowSchema,
    sql: `SELECT e.tool_name, e.input_tokens AS input_tokens
          FROM otel_events e
          JOIN sessions s USING (session_id)
          WHERE e.tool_name IN (SELECT value FROM json_each($tool_names_json))
            AND e.input_tokens IS NOT NULL
            AND ($from_iso IS NULL OR e.timestamp >= $from_iso)
            AND ($to_iso IS NULL OR e.timestamp <= $to_iso)
            AND s.cwd = $cwd
            AND ${attributedAccountForTimestamp('e.timestamp')}
          ORDER BY e.tool_name, input_tokens`,
  })

  app.openapi(getTimeline, (context) => {
    const query = context.req.valid('query')
    const resolved = parseTokenWindowOrError(query)
    if (!resolved.ok) return context.json({ error: resolved.error }, 400)
    const { window, accountId } = resolved
    const otelPoints = queryTimeline({ window, cwd: query.cwd, accountId })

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
    const sessionPoints = findTimelineHourFromSessions.all({
      from_iso: window.fromIso,
      to_iso: window.toIso,
      cwd: query.cwd ?? null,
      account_id: accountId,
    })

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
    const resolved = parseTokenWindowOrError(query)
    if (!resolved.ok) return context.json({ error: resolved.error }, 400)
    const { window, accountId } = resolved
    const lengthRows = query.cwd
      ? findPromptLengthsWithCwd.all({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          cwd: query.cwd,
          account_id: accountId,
        })
      : findPromptLengthsNoCwd.all({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          account_id: accountId,
        })
    const lengths = lengthRows.map((row) => row.length)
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
        count,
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
    const rows = findTokensByModel.all({
      from_iso: window.fromIso,
      to_iso: window.toIso,
      cwd: query.cwd ?? null,
      account_id: query.account_id ?? null,
    })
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
    // by-project ignores its own cwd filter (would always return one row).
    // The page's cwd filter is for cross-panel filtering, not for narrowing
    // this panel.
    const rows = findTokensByProject.all({
      from_iso: window.fromIso,
      to_iso: window.toIso,
      account_id: query.account_id ?? null,
    })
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
    const points = queryTimeline({
      window,
      cwd: query.cwd,
      accountId: query.account_id ?? null,
    }).map((point) => {
      const billable = point.input + point.cache_read + point.cache_create
      const hitDenom = point.cache_read + point.input
      // hit_rate is undefined when a bucket has no input AND no cache_read —
      // a zero-traffic period. Returning 0 conflates "we tried and missed"
      // with "we didn't try." Null lets the chart skip the point.
      return {
        bucketStart: point.bucketStart,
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
    const spikes: Array<{ bucketStart: string; cache_create_tokens: number }> =
      []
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
        spikes.push({
          bucketStart: point.bucketStart,
          cache_create_tokens: currentCreate,
        })
      }
    }
    return context.json(
      {
        bucket: window.bucket,
        points: points.map(({ bucketStart, hit_rate, billable }) => ({
          bucketStart,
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
    let sortKey: 'tokens' | 'cost' | 'started_at' | 'effective_tokens'
    if (query.sort === 'tokens') sortKey = 'tokens'
    else if (query.sort === 'cost') sortKey = 'cost'
    else if (query.sort === 'started_at') sortKey = 'started_at'
    else sortKey = 'effective_tokens'
    const activeWhere: Array<'from' | 'to' | 'cwd' | 'account'> = []
    if (window.fromIso !== null) activeWhere.push('from')
    if (window.toIso !== null) activeWhere.push('to')
    if (query.cwd !== undefined) activeWhere.push('cwd')
    if (query.account_id !== undefined) activeWhere.push('account')
    const items = listSessions.all({
      params: {
        from_iso: window.fromIso,
        to_iso: window.toIso,
        cwd: query.cwd ?? null,
        account_id: query.account_id ?? null,
        limit: query.limit,
        offset: query.offset,
      },
      where: activeWhere,
      orderBy: sortKey,
    })
    const total =
      countSessions.one({
        from_iso: window.fromIso,
        to_iso: window.toIso,
        cwd: query.cwd ?? null,
        account_id: query.account_id ?? null,
      })?.count ?? 0
    return context.json({ items, total }, 200)
  })

  app.openapi(getByTool, (context) => {
    const query = context.req.valid('query')
    const resolved = parseTokenWindowOrError(query)
    if (!resolved.ok) return context.json({ error: resolved.error }, 400)
    // Aggregate call count and total input tokens per tool. Rows with NULL
    // input_tokens are included in call_count but not in the average.
    const { window, accountId } = resolved
    const rows = query.cwd
      ? findTokensByToolWithCwd.all({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          cwd: query.cwd,
          account_id: accountId,
        })
      : findTokensByToolNoCwd.all({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          account_id: accountId,
        })
    if (rows.length === 0) return context.json({ tools: [] }, 200)

    // Single query for all tool percentile values — one round-trip instead of
    // one per tool. Results arrive pre-sorted (tool_name, v) so grouping in JS
    // is a linear scan with no extra sort. The IN-list is passed as a JSON
    // array and expanded via SQLite's json_each so the SQL stays static.
    const toolNamesJson = JSON.stringify(rows.map((row) => row.tool_name))
    const allValues = query.cwd
      ? findToolValuesWithCwd.all({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          cwd: query.cwd,
          tool_names_json: toolNamesJson,
          account_id: accountId,
        })
      : findToolValuesNoCwd.all({
          from_iso: window.fromIso,
          to_iso: window.toIso,
          tool_names_json: toolNamesJson,
          account_id: accountId,
        })

    const valuesByTool = new Map<string, number[]>()
    for (const { tool_name, input_tokens } of allValues) {
      const existing = valuesByTool.get(tool_name)
      if (existing) {
        existing.push(input_tokens)
      } else {
        valuesByTool.set(tool_name, [input_tokens])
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
    const accountId = query.account_id ?? null
    const points = queryTimeline({ window, cwd: query.cwd, accountId })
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
    const peak = queryPeakBurn({ window, cwd: query.cwd, accountId })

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
      const prevPoints = queryTimeline({
        window: prevRange,
        cwd: query.cwd,
        accountId,
      })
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
