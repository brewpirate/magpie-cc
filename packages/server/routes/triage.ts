import {
  computeStruggleScore,
  ErrorSchema,
  type StruggleLabelJudgment,
  StruggleLabelJudgmentSchema,
  type StruggleScore,
  type StruggleSignalKind,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { Database } from 'bun:sqlite'
import { readSession } from '../lib/session_reader'

/**
 * Maximum sessions ranked per request. Even with caching, a cold pass means
 * reading and parsing every JSONL — capping at 100 keeps the worst-case load
 * bounded while still surfacing more than the page can comfortably display.
 */
const MAX_TRIAGE_SESSIONS = 100

const TriageSessionSchema = z.object({
  session_id: z.string(),
  cwd: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  score: z.number(),
  /**
   * Score per hour of session duration. The triage list ranks by this rather
   * than raw score so a long idle session can't outrank a tight 15-minute
   * struggle burst. Live sessions use `Date.now()` for the open-end of the
   * span.
   */
  score_per_hour: z.number(),
  /**
   * Operator-supplied ground-truth label, or null when the session is
   * unjudged. Captured via {@link postSessionJudgment}. Tier 2.5
   * calibration fits engine weights and thresholds against these.
   */
  judgment: StruggleLabelJudgmentSchema.nullable(),
  by_kind: z.object({
    'duplicate-tool': z.number(),
    'output-collapse': z.number(),
    'stderr-retry': z.number(),
    'thinking-spike': z.number(),
    'time-gap': z.number(),
    'plan-mode-no-exit': z.number(),
    'task-reminder': z.number(),
    'rare-command': z.number(),
  }),
})

const TriageResponseSchema = z.object({
  sessions: z.array(TriageSessionSchema),
  scanned: z.number(),
})

const getTriageSessions = createRoute({
  method: 'get',
  path: '/sessions',
  tags: ['Triage'],
  summary: 'Sessions ranked by struggle score',
  request: {
    query: z.object({
      range: z
        .enum(['today', '24h', '7d', '30d', 'all'])
        .optional()
        .default('7d'),
      limit: z.coerce
        .number()
        .min(1)
        .max(MAX_TRIAGE_SESSIONS)
        .optional()
        .default(50),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: TriageResponseSchema } },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Engine failure',
    },
  },
})

interface SessionRow {
  session_id: string
  cwd: string | null
  started_at: string | null
  ended_at: string | null
}

const SessionRowSchema = z.object({
  session_id: z.string(),
  cwd: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
})

const JudgmentRowSchema = z.object({
  session_id: z.string(),
  judgment: StruggleLabelJudgmentSchema,
  judged_at: z.iso.datetime(),
  notes: z.string().nullable(),
})

const JudgmentBodySchema = z.object({
  judgment: StruggleLabelJudgmentSchema,
  notes: z.string().nullable().optional(),
})

const postSessionJudgment = createRoute({
  method: 'post',
  path: '/sessions/{id}/judge',
  tags: ['Triage'],
  summary: 'Set or replace the ground-truth judgment for a session',
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: { 'application/json': { schema: JudgmentBodySchema } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: JudgmentRowSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body or session id',
    },
  },
})

const deleteSessionJudgment = createRoute({
  method: 'delete',
  path: '/sessions/{id}/judge',
  tags: ['Triage'],
  summary: 'Clear the ground-truth judgment for a session',
  request: {
    params: z.object({ id: z.string() }),
  },
  responses: {
    204: { description: 'Cleared (or no-op if absent)' },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
  },
})

/** Milliseconds per hour — used by {@link durationHours}. */
const MS_PER_HOUR = 60 * 60 * 1000

/**
 * Floor on the denominator when computing `score_per_hour`. Without it a
 * 30-second session with one signal produces an astronomical rate.
 */
const MIN_HOURS_FOR_RATE = 0.1

/**
 * Returns the session's wall-clock duration in hours, or `null` when the
 * timestamps are missing, unparseable, or self-inconsistent (end before
 * start). Callers must treat `null` as "duration unknown" and rank such
 * sessions separately rather than substituting a floor — substituting
 * inflates the rate by ~10× and falsely promotes a corrupted-timestamp
 * session to the top of the triage list.
 */
export function durationHours(
  started_at: string | null,
  ended_at: string | null,
): number | null {
  if (!started_at) return null
  const start = Date.parse(started_at)
  if (Number.isNaN(start)) return null
  const end = ended_at ? Date.parse(ended_at) : Date.now()
  if (Number.isNaN(end) || end <= start) return null
  return (end - start) / MS_PER_HOUR
}

const dateClauseFor: Record<'today' | '24h' | '7d' | '30d' | 'all', string> = {
  today: "DATE(started_at, 'localtime') = DATE('now', 'localtime')",
  '24h': "started_at >= DATETIME('now', '-24 hours')",
  '7d': "started_at >= DATETIME('now', '-7 days')",
  '30d': "started_at >= DATETIME('now', '-30 days')",
  all: '1=1',
}

/**
 * Forensic ranking surface — sorts recent sessions by their struggle score
 * so the operator can pick the most problematic ones to inspect. Compute is
 * server-side because the dashboard would otherwise have to fetch every
 * session's full events payload just to score it, which scales poorly.
 *
 * Score computation reuses the shared engine from `@helios/core` so the
 * ranked list and the per-session card cannot disagree.
 */
export function triageRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getTriageSessions, (c) => {
    const { range, limit } = c.req.valid('query')
    const dateClause = dateClauseFor[range]

    // Pull session metadata in a single query — we only need the fields the
    // response carries, no joins.
    const rows = db
      .prepare(
        `SELECT session_id, cwd, started_at, ended_at
         FROM sessions
         WHERE ${dateClause}
         ORDER BY started_at DESC
         LIMIT ?`,
      )
      .all(limit)
    const sessions = z.array(SessionRowSchema).parse(rows)

    // Pull all ground-truth labels for the candidate sessions in one query
    // and join in memory — avoids a per-session lookup inside the rank loop.
    const judgmentBySession = new Map<string, StruggleLabelJudgment>()
    if (sessions.length > 0) {
      const placeholders = sessions.map(() => '?').join(',')
      const ids = sessions.map((s) => s.session_id)
      const labelRows = db
        .prepare(
          `SELECT session_id, judgment FROM struggle_labels
           WHERE session_id IN (${placeholders})`,
        )
        .all(...ids) as Array<{ session_id: string; judgment: string }>
      for (const row of labelRows) {
        const parsed = StruggleLabelJudgmentSchema.safeParse(row.judgment)
        if (parsed.success) judgmentBySession.set(row.session_id, parsed.data)
      }
    }

    const ranked: Array<{
      row: SessionRow
      score: StruggleScore
      scorePerHour: number
    }> = []
    for (const row of sessions) {
      const result = readSession(db, row.session_id)
      if (!result) continue
      const score = computeStruggleScore(
        result.events.map((event) => {
          const attachment = event.attachment
          const attachmentType =
            typeof attachment === 'object' &&
            attachment !== null &&
            typeof (attachment as { type?: unknown }).type === 'string'
              ? (attachment as { type: string }).type
              : undefined
          return {
            uuid: event.uuid,
            ts_ms: event.ts_ms,
            type: event.type,
            attachment:
              attachmentType === undefined
                ? undefined
                : { type: attachmentType },
            message: event.message,
          }
        }),
      )
      if (score.total < 1) continue
      const hours = durationHours(row.started_at, row.ended_at)
      // When duration is unknown (missing/corrupted timestamps) we can't
      // honestly compute a rate. Substituting MIN_HOURS_FOR_RATE would
      // inflate the rate ~10× and shove a corrupted-data session to the
      // top of triage. Pinning the rate to 0 instead sinks it to the
      // bottom but keeps it visible so the operator can spot the bad
      // data. The raw `score` is still surfaced in the payload.
      const scorePerHour =
        hours === null ? 0 : score.total / Math.max(hours, MIN_HOURS_FOR_RATE)
      ranked.push({ row, score, scorePerHour })
    }

    ranked.sort((a, b) => b.scorePerHour - a.scorePerHour)

    return c.json(
      {
        sessions: ranked.map(({ row, score, scorePerHour }) => ({
          session_id: row.session_id,
          cwd: row.cwd,
          started_at: row.started_at,
          ended_at: row.ended_at,
          score: score.total,
          score_per_hour: Number(scorePerHour.toFixed(2)),
          judgment: judgmentBySession.get(row.session_id) ?? null,
          by_kind: score.byKind as Record<StruggleSignalKind, number>,
        })),
        scanned: sessions.length,
      },
      200,
    )
  })

  app.openapi(postSessionJudgment, async (c) => {
    const { id } = c.req.valid('param')
    const body = c.req.valid('json')
    const judgedAt = new Date().toISOString()
    db.prepare(
      `INSERT INTO struggle_labels (session_id, judgment, judged_at, notes)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         judgment = excluded.judgment,
         judged_at = excluded.judged_at,
         notes = excluded.notes`,
    ).run(id, body.judgment, judgedAt, body.notes ?? null)
    return c.json(
      {
        session_id: id,
        judgment: body.judgment,
        judged_at: judgedAt,
        notes: body.notes ?? null,
      },
      200,
    )
  })

  app.openapi(deleteSessionJudgment, (c) => {
    const { id } = c.req.valid('param')
    db.prepare(`DELETE FROM struggle_labels WHERE session_id = ?`).run(id)
    return c.body(null, 204)
  })

  return app
}
