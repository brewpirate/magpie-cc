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
export interface ListSessionsOpts {
  db: Database
  range: Range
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
export function listSessions(opts: ListSessionsOpts): ListSessionsResult {
  const { db, range, page, limit, source, model, hasErrors, tagSlugs } = opts
  const offset = (page - 1) * limit

  // Note: every column SELECTed here must end up on a row that satisfies
  // SessionSchema at the route boundary. user_title comes from the LEFT
  // JOIN; tags are stitched in by `attachTagsToSessions` below.
  // All filter columns live on `sessions`, so bare names are unambiguous
  // even after the LEFT JOIN to ops_session_overrides below.
  const conditions: string[] = [dateFilterFor(range, 'started_at')]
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
  const where = `WHERE ${conditions.join(' AND ')}`

  const total = CountRowSchema.parse(
    db.prepare(`SELECT COUNT(*) AS n FROM sessions s ${where}`).get(...args),
  ).n

  const rawSessions = db
    .prepare(
      `SELECT s.session_id, s.source, s.cwd, s.git_branch, s.model,
              s.started_at, s.ended_at, s.total_tokens, s.effective_tokens,
              s.cost_usd, s.error_count, s.stop_reason, s.title,
              o.user_title AS user_title
       FROM sessions s
       LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
       ${where}
       ORDER BY s.started_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset) as Array<{ session_id: string }>

  const sessions = attachTagsToSessions(db, rawSessions)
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
