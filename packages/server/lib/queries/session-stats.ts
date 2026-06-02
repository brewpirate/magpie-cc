import { SessionRowSchema } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, type QueryHandle, type SqliteAdapter } from 'zqlite'
import { attributedAccountForSession } from '../accounts/sql-fragments'
import { localDayString, type Range, rangeCutoffFor } from '../daybucket'
import { CountRowSchema } from './common'
import { attachTagsToSessions } from './session-tags'

/**
 * Cap on rows returned by the by-project rollup so a long tail of one-off cwds
 * doesn't bloat the response or the chart that consumes it.
 */
const TOP_PROJECTS_LIMIT = 20
const OutcomeDailyRowSchema = z.object({
  date: z.string(),
  errored: z.number().int(),
  rate_limited: z.number().int(),
  truncated: z.number().int(),
  unfinished: z.number().int(),
  ok: z.number().int(),
  total: z.number().int(),
})
const StatsByProjectRowSchema = z.object({
  cwd: z.string(),
  session_count: z.number().int(),
  effective_tokens: z.number().nullable(),
})

/**
 * Argument bag for {@link listSessions}. Uses an options object because the
 * function takes more than two parameters; `hasErrors` is the boolean form
 * of the route's `has_errors` query param, normalised at the route boundary.
 */
/**
 * Sort order for {@link listSessions}.
 *
 * - `recent` (default): newest started_at first — the existing dashboard
 *    behaviour that callers without an explicit sort still depend on.
 * - `duration_desc`: longest sessions first (NULL durations sink to the end).
 *    Drives the "Longest session" stat tile.
 * - `tokens_desc`: highest total_tokens first. Drives the "Heaviest session"
 *    stat tile when we add it.
 */
export type SessionSort = 'recent' | 'duration_desc' | 'tokens_desc'

/**
 * Sessions endpoint accepts {@link Range} plus `'all'` for all-time queries.
 * Matches the `ProjectRange` extension pattern in `routes/projects.ts`.
 * Used by the longest-session / heaviest-session highlight tiles where
 * the user's actual outliers are usually older than the standard 30d
 * window.
 */
export type SessionsRange = Range | 'all'

/**
 * Options bag for {@link listSessions}. `range` is required (the route's
 * range param). All other filters (`source`, `model`, `hasErrors`,
 * `tagSlugs`, `sort`) are optional — `listSessions` picks the matching
 * SQL shape based on which are present.
 */
export interface ListSessionsOpts {
  db: SqliteAdapter
  range: SessionsRange
  page: number
  limit: number
  source?: string
  model?: string
  hasErrors?: boolean
  /**
   * Tag slugs the session must possess (AND semantics — every slug must
   * match). Empty/undefined disables tag filtering. Issue #113.
   */
  tagSlugs?: string[]
  /** Sort order — defaults to `recent`. */
  sort?: SessionSort
  /**
   * Account-facet filter (issue #306, Phase 4). When set, restricts the
   * result to sessions whose attributed account (the `account_switches`
   * row in force at `started_at`) matches. Undefined disables the filter
   * — null is not a separate "unattributed only" mode; pre-Phase-2
   * sessions naturally drop out of an account-scoped view.
   */
  accountId?: string
}

/**
 * Page of sessions plus the total row count for the same filter. `sessions`
 * is `unknown[]` because validation lives at the route boundary — a typed
 * return here would lie about what this function actually checked. Callers
 * must run the rows through `SessionSchema.array().parse(...)` (or a narrower
 * schema) before using individual fields.
 */
export interface ListSessionsResult {
  total: number
  page: number
  limit: number
  sessions: unknown[]
}

/**
 * Outcome counts for one local-time day. Buckets are mutually exclusive —
 * each session contributes to exactly one column — so the columns sum to
 * `total`.
 */
export interface OutcomeDailyRow {
  date: string
  errored: number
  rate_limited: number
  truncated: number
  unfinished: number
  ok: number
  total: number
}

/** Wrapper around {@link OutcomeDailyRow}s, sorted ascending by date. */
export interface OutcomesResult {
  daily: OutcomeDailyRow[]
}

/**
 * One project (working directory) row. `effective_tokens` is nullable
 * because SQLite's `SUM` returns NULL when every contributing session has
 * `effective_tokens = 0` and the column is otherwise unconstrained.
 */
export interface ByProjectRow {
  cwd: string
  session_count: number
  effective_tokens: number | null
}

/** Wrapper around the top-{@link TOP_PROJECTS_LIMIT} projects list. */
export interface ByProjectResult {
  projects: ByProjectRow[]
}

/**
 * Raw row shape from {@link buildListSessionsQueries}'s SELECT. Derived from
 * {@link SessionRowSchema} via `.pick(...)` so the field set stays
 * synchronised with the canonical schema. `source` is widened to nullable
 * because legacy rows can have it absent (the route boundary's
 * `SessionSchema` mirrors this override). `has_branches` arrives as 0/1
 * from SQLite's `EXISTS` and is coerced to boolean after the query.
 * `user_title` comes from the LEFT JOIN to `ops_session_overrides`.
 */
const ListSessionRowSchema = SessionRowSchema.pick({
  session_id: true,
  cwd: true,
  git_branch: true,
  model: true,
  started_at: true,
  ended_at: true,
  last_event_ts: true,
  total_tokens: true,
  effective_tokens: true,
  cost_usd: true,
  error_count: true,
  stop_reason: true,
  title: true,
  forked_from_session_id: true,
  forked_from_message_uuid: true,
}).extend({
  source: z.string().nullable(),
  has_branches: z.number().int(),
  user_title: z.string().nullable(),
  // Resolved at query time via correlated subquery against `account_switches`
  // (issue #306, Phase 4). Null for sessions started before the Phase 2
  // boundary or when no switches have happened yet.
  account_id: z.string().nullable(),
})

/**
 * Parameter shape for {@link buildListSessionsQueries}. All filters are
 * optional at the caller level but expressed as `null`-or-value here so the
 * SQL can stay static (`($x IS NULL OR column = $x)`). The two date params
 * cover the two different comparison modes the original filter used:
 *
 * - `started_at_min` for rolling windows like `24h` (ISO comparison)
 * - `local_day_min` for calendar-day ranges like `today` / `7d` / `30d`
 *   (`DATE(started_at, 'localtime') >= $local_day_min` comparison)
 *
 * `tag_slugs_json` carries a JSON-encoded array; SQLite's `json_each`
 * expands it inside the IN clause without dynamic placeholder generation.
 * `tag_count` is the array length, used by the HAVING clause to enforce
 * AND semantics (session must possess ALL listed tags).
 */
const ListSessionsParamsSchema = z.object({
  started_at_min: z.string().nullable(),
  local_day_min: z.string().nullable(),
  source: z.string().nullable(),
  model: z.string().nullable(),
  has_errors_only: z.number().int(),
  tag_slugs_json: z.string(),
  tag_count: z.number().int(),
  // Issue #306, Phase 4. Null disables the filter; the SQL predicate
  // short-circuits before the correlated subquery runs (see
  // `attributedAccountForSession`).
  account_id: z.string().nullable(),
  limit: z.number().int(),
  offset: z.number().int(),
})

/**
 * Parameter shape for the COUNT(*) sibling — identical to
 * {@link ListSessionsParamsSchema} minus pagination.
 */
const CountListedSessionsParamsSchema = ListSessionsParamsSchema.omit({
  limit: true,
  offset: true,
})

/**
 * WHERE clause shared by the count and select queries. Each filter
 * collapses to a no-op (`$param IS NULL OR ...`) when the caller passes
 * `null`, so the prepared statement stays static across all combinations
 * of active filters.
 */
const FILTER_CLAUSE = `WHERE 1=1
    AND ($started_at_min IS NULL OR s.started_at >= $started_at_min)
    AND ($local_day_min IS NULL OR DATE(s.started_at, 'localtime') >= $local_day_min)
    AND ($source IS NULL OR s.source = $source)
    AND ($model IS NULL OR s.model = $model)
    AND ($has_errors_only = 0 OR s.error_count > 0)
    AND ($tag_count = 0 OR s.session_id IN (
      SELECT st.session_id FROM ops_session_tags st
      JOIN ops_tags t ON t.tag_id = st.tag_id
      WHERE t.slug IN (SELECT value FROM json_each($tag_slugs_json))
      GROUP BY st.session_id HAVING COUNT(DISTINCT t.slug) = $tag_count
    ))
    AND ${attributedAccountForSession('s')}`

/**
 * Columns the SELECT projects. `has_branches` is a correlated `EXISTS`
 * (cheap because `idx_sessions_forked_from` covers the lookup column);
 * `user_title` comes from the LEFT JOIN to `ops_session_overrides`.
 */
const SELECT_COLUMNS = `s.session_id, s.source, s.cwd, s.git_branch, s.model,
    s.started_at, s.ended_at, s.last_event_ts, s.total_tokens, s.effective_tokens,
    s.cost_usd, s.error_count, s.stop_reason, s.title,
    s.forked_from_session_id, s.forked_from_message_uuid,
    EXISTS(SELECT 1 FROM sessions b WHERE b.forked_from_session_id = s.session_id) AS has_branches,
    o.user_title AS user_title,
    (SELECT account_id FROM account_switches
     WHERE switched_at <= s.started_at
     ORDER BY switched_at DESC LIMIT 1) AS account_id`

/**
 * `ORDER BY` fragments keyed by {@link SessionSort}. Each sort gets its
 * own prepared statement because SQLite cannot parameterise the sort
 * column / expression.
 *
 * Duration is computed from `started_at` / `ended_at` rather than the
 * `duration_ms` column — the latter exists in the schema but is never
 * populated by sync. After issue #154, live sessions have
 * `ended_at IS NULL` indefinitely; falling back to `last_event_ts` (then
 * `CURRENT_TIMESTAMP` for the placeholder-row case) keeps still-running
 * sessions sortable on their actual elapsed time instead of pinning them
 * to 0.
 */
const SORT_CLAUSES: Record<SessionSort, string> = {
  recent: 'ORDER BY s.started_at DESC',
  duration_desc: `ORDER BY (
    julianday(COALESCE(s.ended_at, s.last_event_ts, CURRENT_TIMESTAMP)) - julianday(s.started_at)
  ) DESC`,
  tokens_desc: 'ORDER BY s.total_tokens DESC',
}

/** Handle type for the total-count query (shares the filter clause, no ORDER BY). */
type CountQuery = QueryHandle<
  typeof CountListedSessionsParamsSchema,
  typeof CountRowSchema
>
/** Handle type for one paginated list query; there's one of these per sort order. */
type ListQuery = QueryHandle<
  typeof ListSessionsParamsSchema,
  typeof ListSessionRowSchema
>

/** Bundle of prepared statements backing the session list: a count plus one list handle per sort order. */
interface ListSessionsQueries {
  count: CountQuery
  bySort: Record<SessionSort, ListQuery>
}

/**
 * Lazy per-`db` cache of prepared statements. Tests use `newMemoryDb()` for
 * each test, so each `db` gets its own set of prepared statements that
 * vanish with the database. `WeakMap` keeps the cache GC-able when the
 * caller drops its db reference.
 */
const queryCache = new WeakMap<SqliteAdapter, ListSessionsQueries>()

/**
 * Prepare the count + per-sort list statements for one `db`. One list handle
 * is built per sort order (rather than splicing ORDER BY into a single
 * statement) so each ORDER BY column gets its own prepared, index-friendly
 * plan. Memoised by {@link getListSessionsQueries}.
 */
function buildListSessionsQueries(db: SqliteAdapter): ListSessionsQueries {
  const count = defineQuery({
    db,
    params: CountListedSessionsParamsSchema,
    result: CountRowSchema,
    sql: `SELECT COUNT(*) AS count FROM sessions s ${FILTER_CLAUSE}`,
  })
  const bySort = {} as Record<SessionSort, ListQuery>
  for (const sort of Object.keys(SORT_CLAUSES) as SessionSort[]) {
    bySort[sort] = defineQuery({
      db,
      params: ListSessionsParamsSchema,
      result: ListSessionRowSchema,
      sql: `SELECT ${SELECT_COLUMNS}
            FROM sessions s
            LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
            ${FILTER_CLAUSE}
            ${SORT_CLAUSES[sort]}
            LIMIT $limit OFFSET $offset`,
    })
  }
  return { count, bySort }
}

/**
 * Return the cached list-query bundle for `db`, building it on first use. The
 * {@link queryCache} WeakMap keys on the db so each in-memory test database
 * gets its own statements and they're GC'd with it.
 */
function getListSessionsQueries(db: SqliteAdapter): ListSessionsQueries {
  let cached = queryCache.get(db)
  if (!cached) {
    cached = buildListSessionsQueries(db)
    queryCache.set(db, cached)
  }
  return cached
}

/**
 * Translate a {@link SessionsRange} into the two nullable date params the
 * unified SQL filter consumes:
 *
 * - `started_at_min` (ISO datetime) — for the rolling `24h` window where
 *   the original SQL used `DATETIME('now', '-24 hours')`.
 * - `local_day_min` (`YYYY-MM-DD`, local) — for calendar-day ranges
 *   `today` / `7d` / `30d` where the original SQL used
 *   `DATE(col, 'localtime') >= DATE('now', '-N days', 'localtime')`.
 *
 * The `today` case was originally an equality (`= DATE('now', ...)`) but
 * `>=` produces the same result for non-future-dated rows — sessions
 * cannot start in the future, so today's local date as the lower bound is
 * equivalent.
 *
 * Returns both fields null for `range === 'all'` so both filter clauses
 * short-circuit.
 */
function rangeToDateParams(range: SessionsRange): {
  started_at_min: string | null
  local_day_min: string | null
} {
  if (range === 'all') return { started_at_min: null, local_day_min: null }
  if (range === '24h') {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)
    return { started_at_min: cutoff.toISOString(), local_day_min: null }
  }
  const today = new Date()
  // Map range presets to days-back. The offsets are off-by-one because
  // the ranges are *inclusive of today*: `7d` means today plus the six
  // calendar days before it; `30d` means today plus the twenty-nine
  // before it. Flattened from a nested ternary to satisfy
  // biome/noNestedTernary.
  let daysBack: number
  if (range === 'today') daysBack = 0
  else if (range === '7d')
    daysBack = 6 // 7 days inclusive of today
  else daysBack = 29 // 30 days inclusive of today
  const cutoff = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - daysBack,
  )
  return {
    started_at_min: null,
    local_day_min: localDayString(cutoff),
  }
}

/**
 * Paginated session list with multi-filter support. Powers the dashboard's
 * Sessions index page. The shape variations driven by `source` / `model` /
 * `hasErrors` / `tagSlugs` resolve via a cached `defineQuery` handle per
 * combination (see `getListSessionsQueries`); the route doesn't reach for
 * raw `db.prepare`.
 */
export function listSessions(opts: ListSessionsOpts): ListSessionsResult {
  const {
    db,
    range,
    page,
    limit,
    source,
    model,
    hasErrors,
    tagSlugs,
    sort,
    accountId,
  } = opts
  const offset = (page - 1) * limit
  const queries = getListSessionsQueries(db)
  const dateParams = rangeToDateParams(range)
  const sharedFilters = {
    started_at_min: dateParams.started_at_min,
    local_day_min: dateParams.local_day_min,
    source: source ?? null,
    model: model ?? null,
    has_errors_only: hasErrors === true ? 1 : 0,
    tag_slugs_json: JSON.stringify(tagSlugs ?? []),
    tag_count: tagSlugs?.length ?? 0,
    account_id: accountId ?? null,
  }

  const total = queries.count.one(sharedFilters)?.count ?? 0

  // SQLite returns the EXISTS column as 0/1; SessionSchema declares
  // `has_branches: boolean`. Coerce at the query boundary so the route
  // doesn't have to know the row was a number originally. Issue #175.
  const rawSessions = queries.bySort[sort ?? 'recent'].all({
    ...sharedFilters,
    limit,
    offset,
  })
  const coerced = rawSessions.map((row) => ({
    ...row,
    has_branches: row.has_branches === 1,
  }))
  const sessions = attachTagsToSessions(db, coerced)
  return { total, page, limit, sessions }
}

/**
 * Daily session outcome buckets (errored / rate_limited / truncated /
 * unfinished / ok). Bucket logic is mutually exclusive — each session lands
 * in exactly one column per day.
 */
export function getSessionOutcomes(
  db: SqliteAdapter,
  range: Range,
): OutcomesResult {
  const { offsetDays, hoursWindow } = rangeCutoffFor(range)

  const selectOutcomesDaily = defineQuery({
    db,
    params: z.object({
      offset_days: z.number().int().nullable(),
      hours_window: z.number().int().nullable(),
    }),
    result: OutcomeDailyRowSchema,
    sql: `SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
        SUM(CASE WHEN rate_limit_hit=1 AND error_count=0 THEN 1 ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
        SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS unfinished,
        SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS ok,
        COUNT(*) AS total
      FROM sessions
      WHERE ($offset_days IS NULL OR DATE(started_at, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
        AND ($hours_window IS NULL OR started_at >= DATETIME('now', '-' || $hours_window || ' hours'))
      GROUP BY date ORDER BY date`,
  })

  const daily = selectOutcomesDaily.all({
    offset_days: offsetDays,
    hours_window: hoursWindow,
  })
  return { daily }
}

/**
 * Top working directories ordered by effective tokens consumed in `range`.
 * Limited to 20 — the dashboard's by-project view shows a fixed list.
 */
export function getSessionsByProject(
  db: SqliteAdapter,
  range: Range,
): ByProjectResult {
  const { offsetDays, hoursWindow } = rangeCutoffFor(range)

  const selectTopProjects = defineQuery({
    db,
    params: z.object({
      offset_days: z.number().int().nullable(),
      hours_window: z.number().int().nullable(),
    }),
    result: StatsByProjectRowSchema,
    sql: `SELECT cwd, COUNT(*) AS session_count, SUM(effective_tokens) AS effective_tokens
          FROM sessions
          WHERE cwd IS NOT NULL
            AND ($offset_days IS NULL OR DATE(started_at, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
            AND ($hours_window IS NULL OR started_at >= DATETIME('now', '-' || $hours_window || ' hours'))
          GROUP BY cwd ORDER BY effective_tokens DESC LIMIT ${TOP_PROJECTS_LIMIT}`,
  })

  return {
    projects: selectTopProjects.all({
      offset_days: offsetDays,
      hours_window: hoursWindow,
    }),
  }
}
