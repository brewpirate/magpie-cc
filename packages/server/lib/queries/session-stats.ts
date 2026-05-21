import type { Database } from 'bun:sqlite'
import { z } from 'zod'
import { dateFilterFor, type Range } from '../daybucket'
import { attachTagsToSessions } from './session-tags'
import { CountRowSchema } from './common'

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

export interface ListSessionsOpts {
  db: Database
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
 * Paginated session list filtered by range + optional source/model/has_errors.
 * Returns the total row count alongside the page slice so callers can render
 * pagination without a follow-up request.
 */
/** Whitelist of ORDER BY clauses keyed by {@link SessionSort}. Keeping the
 *  mapping in code (not interpolated) keeps the path safe from SQL injection
 *  even when the caller passes the sort value straight through.
 *
 *  Duration is computed from `started_at` / `ended_at` rather than the
 *  `duration_ms` column — the latter exists in the schema but is never
 *  populated by sync. After issue #154, live sessions have `ended_at IS
 *  NULL` indefinitely; falling back to `last_event_ts` (then CURRENT_TIMESTAMP
 *  for the placeholder-row case) keeps still-running sessions sortable on
 *  their actual elapsed time instead of pinning them to 0. */
const SORT_CLAUSES: Record<SessionSort, string> = {
  recent: 'ORDER BY s.started_at DESC',
  duration_desc: `ORDER BY (
    julianday(COALESCE(s.ended_at, s.last_event_ts, CURRENT_TIMESTAMP)) - julianday(s.started_at)
  ) DESC`,
  tokens_desc: 'ORDER BY s.total_tokens DESC',
}

export function listSessions(opts: ListSessionsOpts): ListSessionsResult {
  const { db, range, page, limit, source, model, hasErrors, tagSlugs, sort } =
    opts
  const offset = (page - 1) * limit
  const orderBy = SORT_CLAUSES[sort ?? 'recent']

  // Note: every column SELECTed here must end up on a row that satisfies
  // SessionSchema at the route boundary. user_title comes from the LEFT
  // JOIN; tags are stitched in by `attachTagsToSessions` below.
  // All filter columns live on `sessions`, so bare names are unambiguous
  // even after the LEFT JOIN to ops_session_overrides below. `all` skips
  // the date filter entirely so highlight tiles can surface lifetime
  // outliers, not just the recent window.
  const conditions: string[] =
    range === 'all' ? [] : [dateFilterFor(range, 'started_at')]
  const args: (string | number)[] = []

  if (source) {
    conditions.push('source=?')
    args.push(source)
  }
  if (model) {
    conditions.push('model=?')
    args.push(model)
  }
  if (hasErrors === true) {
    conditions.push('error_count > 0')
  }
  if (tagSlugs && tagSlugs.length > 0) {
    // AND semantics — every requested slug must match a tag the session
    // possesses. `s.session_id` is qualified because the SELECT below
    // LEFT-joins ops_session_overrides, which also has a `session_id`
    // column; the COUNT query qualifies too for consistency even though it
    // doesn't strictly need to.
    const placeholders = tagSlugs.map(() => '?').join(',')
    conditions.push(
      `s.session_id IN (
         SELECT st.session_id FROM ops_session_tags st
         JOIN ops_tags t ON t.tag_id = st.tag_id
         WHERE t.slug IN (${placeholders})
         GROUP BY st.session_id HAVING COUNT(DISTINCT t.slug) = ?
       )`,
    )
    args.push(...tagSlugs, tagSlugs.length)
  }
  // `WHERE 1=1` keeps the clause valid when range='all' with no other
  // filters — saves a conditional WHERE-vs-no-WHERE branch downstream.
  const where =
    conditions.length === 0 ? 'WHERE 1=1' : `WHERE ${conditions.join(' AND ')}`

  const total = CountRowSchema.parse(
    db.prepare(`SELECT COUNT(*) AS n FROM sessions s ${where}`).get(...args),
  ).n

  // `has_branches` is a correlated EXISTS — cheap because
  // `idx_sessions_forked_from` covers the lookup column. Surfaces as `0`/`1`
  // from SQLite; the route boundary parses it through SessionSchema which
  // coerces via `z.boolean()` after attachTags shapes the row. Issue #175.
  const rawSessions = db
    .prepare(
      `SELECT s.session_id, s.source, s.cwd, s.git_branch, s.model,
              s.started_at, s.ended_at, s.last_event_ts, s.total_tokens, s.effective_tokens,
              s.cost_usd, s.error_count, s.stop_reason, s.title,
              s.forked_from_session_id, s.forked_from_message_uuid,
              EXISTS(SELECT 1 FROM sessions b WHERE b.forked_from_session_id = s.session_id) AS has_branches,
              o.user_title AS user_title
       FROM sessions s
       LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
       ${where}
       ${orderBy}
       LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset) as Array<{
    session_id: string
    has_branches: number
  }>

  // SQLite returns the EXISTS column as 0/1; SessionSchema declares
  // `has_branches: boolean`. Coerce at the query boundary so the route
  // doesn't have to know the row was a number originally. Issue #175.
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
export function getSessionOutcomes(db: Database, range: Range): OutcomesResult {
  const filterClause = dateFilterFor(range, 'started_at')

  const daily = db
    .prepare(
      `SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
        SUM(CASE WHEN rate_limit_hit=1 AND error_count=0 THEN 1 ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
        SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS unfinished,
        SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS ok,
        COUNT(*) AS total
      FROM sessions WHERE ${filterClause}
      GROUP BY date ORDER BY date`,
    )
    .all()

  return { daily: z.array(OutcomeDailyRowSchema).parse(daily) }
}

/**
 * Top working directories ordered by effective tokens consumed in `range`.
 * Limited to 20 — the dashboard's by-project view shows a fixed list.
 */
export function getSessionsByProject(
  db: Database,
  range: Range,
): ByProjectResult {
  const filterClause = dateFilterFor(range, 'started_at')

  const projects = db
    .prepare(
      `SELECT cwd, COUNT(*) AS session_count, SUM(effective_tokens) AS effective_tokens
       FROM sessions WHERE cwd IS NOT NULL AND ${filterClause}
       GROUP BY cwd ORDER BY effective_tokens DESC LIMIT ${TOP_PROJECTS_LIMIT}`,
    )
    .all()

  return { projects: z.array(StatsByProjectRowSchema).parse(projects) }
}
