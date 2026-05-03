import type { Database } from 'bun:sqlite'
import type { Session } from '@helios/core'
import { dateFilterFor, type Range } from '../daybucket'

export interface ListSessionsOpts {
  db: Database
  range: Range
  page: number
  limit: number
  source?: string
  model?: string
  hasErrors?: boolean
}

export interface ListSessionsResult {
  total: number
  page: number
  limit: number
  sessions: Session[]
}

export interface OutcomeDailyRow {
  date: string
  errored: number
  rate_limited: number
  truncated: number
  unfinished: number
  ok: number
  total: number
}

export interface OutcomesResult {
  daily: OutcomeDailyRow[]
}

export interface ByProjectRow {
  cwd: string
  session_count: number
  effective_tokens: number | null
}

export interface ByProjectResult {
  projects: ByProjectRow[]
}

/**
 * Paginated session list filtered by range + optional source/model/has_errors.
 * Returns the total row count alongside the page slice so callers can render
 * pagination without a follow-up request.
 */
export function listSessions(opts: ListSessionsOpts): ListSessionsResult {
  const { db, range, page, limit, source, model, hasErrors } = opts
  const offset = (page - 1) * limit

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
  const where = `WHERE ${conditions.join(' AND ')}`

  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM sessions ${where}`).get(...args) as {
      n: number
    }
  ).n

  const sessions = db
    .prepare(
      `SELECT session_id, source, cwd, git_branch, model, started_at, ended_at, total_tokens, effective_tokens, cost_usd, error_count, stop_reason, title FROM sessions ${where} ORDER BY started_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset) as Session[]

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
    .all() as OutcomeDailyRow[]

  return { daily }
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
       GROUP BY cwd ORDER BY effective_tokens DESC LIMIT 20`,
    )
    .all() as ByProjectRow[]

  return { projects }
}
