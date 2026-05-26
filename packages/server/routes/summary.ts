import { OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { syncSessions } from '../lib/sync_sessions'

/**
 * HTTP route group for the dashboard's main-page aggregates and the
 * "sync now" trigger. Owned the inlined `/summary` + `/sync` endpoints
 * that previously sat directly in `index.ts`; the move makes those
 * endpoints discoverable in `routes/` alongside the rest of the API
 * surface, leaves `index.ts` as pure wiring, and co-locates the three
 * defineQuery handles with their only caller.
 *
 * Date predicates use SQLite's `'localtime'` modifier so "today"
 * matches the operator's wall clock; the week query uses UTC
 * `datetime('now', '-7 days')` matching the original behaviour from
 * before the routes-extraction refactor.
 */
export function summaryRouter(db: SqliteAdapter): OpenAPIHono {
  const findTodaySessionsSummary = defineQuery({
    db,
    params: z.object({}),
    result: z.object({
      sessions: z.number().int(),
      tokens: z.number().nullable(),
      errors: z.number().nullable(),
    }),
    sql: `SELECT COUNT(*) AS sessions, SUM(total_tokens) AS tokens, SUM(error_count) AS errors
          FROM sessions WHERE DATE(started_at,'localtime')=DATE('now','localtime')`,
  })

  const findTodayToolCount = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ toolCount: z.number().int() }),
    sql: "SELECT COUNT(*) AS toolCount FROM tool_calls WHERE DATE(ts,'localtime')=DATE('now','localtime')",
  })

  const findWeekSessionsSummary = defineQuery({
    db,
    params: z.object({}),
    result: z.object({
      sessions: z.number().int(),
      tokens: z.number().nullable(),
    }),
    sql: `SELECT COUNT(*) AS sessions, SUM(total_tokens) AS tokens
          FROM sessions WHERE started_at >= datetime('now','-7 days')`,
  })

  const app = new OpenAPIHono()

  app.get('/summary', (context) => {
    const today = findTodaySessionsSummary.one({}) ?? {
      sessions: 0,
      tokens: null,
      errors: null,
    }
    const toolCount = findTodayToolCount.one({})?.toolCount ?? 0
    const week = findWeekSessionsSummary.one({}) ?? {
      sessions: 0,
      tokens: null,
    }
    return context.json({
      today_sessions: today.sessions ?? 0,
      today_tokens: today.tokens ?? 0,
      today_tools: toolCount,
      today_errors: today.errors ?? 0,
      week_sessions: week.sessions ?? 0,
      week_tokens: week.tokens ?? 0,
    })
  })

  app.post('/sync', (context) => {
    try {
      syncSessions(db)
    } catch (_e) {
      // background sync — swallow per the existing fire-and-forget
      // contract preserved from index.ts's inlined version.
    }
    return context.json({ started: true })
  })

  return app
}
