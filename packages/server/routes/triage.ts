import {
  computeStruggleScore,
  ErrorSchema,
  nowIso,
  type RangePreset,
  RangePresetSchema,
  SessionSignalsResponseSchema,
  type SessionTimespanRow,
  SessionTimespanRowSchema,
  type SignalLabelJudgment,
  SignalLabelJudgmentSchema,
  SignalLabelRowInsertSchema,
  SignalLabelRowSchema,
  SignalLabelSchema,
  type StruggleEvidence,
  type StruggleScore,
  type StruggleSignalEvent,
  type StruggleSignalKind,
  TriageResponseSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'
import { type ParsedEvent, readSession } from '../lib/session_reader'

/**
 * Row shape for {@link findSignalLabelsForSession}. Derived from the core
 * `SignalLabelRowSchema` table schema (the columns this lookup selects) rather
 * than re-declaring them — this previously shadowed the core export by hand.
 * `judgment` is the `SignalLabelJudgmentSchema` enum here, stricter than the
 * old `z.string()`.
 */
const TriageSignalLabelRowSchema = SignalLabelRowSchema.pick({
  signal_kind: true,
  anchor_uuid: true,
  judgment: true,
})

/**
 * Maximum sessions ranked per request. Even with caching, a cold pass means
 * reading and parsing every JSONL — capping at 100 keeps the worst-case load
 * bounded while still surfacing more than the page can comfortably display.
 */
const MAX_TRIAGE_SESSIONS = 100

/**
 * Score a session's parsed events with {@link computeStruggleScore}. Replaces
 * the identical `result.events.map(...)` adapter copy-pasted into both the
 * ranking handler ({@link getTriageSessions}) and the per-session detail
 * handler ({@link getSessionSignals}): the engine wants a narrow
 * {@link StruggleSignalEvent} shape, so each {@link ParsedEvent} is projected
 * down to `{ uuid, ts_ms, type, attachment, message }`, with `attachment`
 * coerced to `{ type }` only when the raw payload actually carries a string
 * `type`. Both call sites must change together if that mapping evolves, so it
 * lives in one place.
 *
 * @param events - The parsed JSONL events from {@link readSession}.
 */
function scoreSessionStruggle(events: readonly ParsedEvent[]): StruggleScore {
  return computeStruggleScore(
    events.map((event) => {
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
          attachmentType === undefined ? undefined : { type: attachmentType },
        message: event.message,
      }
    }),
  )
}

/**
 * GET /sessions — returns recent sessions ranked by struggle score (highest
 * first), so the operator can pick the most problematic ones to inspect.
 * Scoring is server-side over each session's JSONL; `?limit` is capped at
 * {@link MAX_TRIAGE_SESSIONS}.
 */
const getTriageSessions = createRoute({
  method: 'get',
  path: '/sessions',
  tags: ['Triage'],
  summary: 'Sessions ranked by struggle score',
  request: {
    query: z.object({
      range: RangePresetSchema.optional().default('7d'),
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
 * sessions separately rather than substituting a floor.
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

// ─── Per-fire labeling ──────────────────────────────────────────────────

/**
 * GET /sessions/:id/signals — returns each individual signal fire for one
 * session (kind, anchor uuid, evidence, timestamp) with any ground-truth
 * judgment already attached, so the labeling UI can show and edit per-fire
 * verdicts. 404 if the session's JSONL can't be read.
 */
const getSessionSignals = createRoute({
  method: 'get',
  path: '/sessions/{id}/signals',
  tags: ['Triage'],
  summary: 'Per-signal-fire detail for a session, with attached labels',
  request: {
    params: z.object({ id: z.string() }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: SessionSignalsResponseSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session JSONL not found',
    },
  },
})

const JudgmentBodySchema = z.object({
  signal_kind: z.string(),
  anchor_uuid: z.string(),
  judgment: SignalLabelJudgmentSchema,
  notes: z.string().nullable().optional(),
})

/**
 * POST /sessions/:id/signals/judge — sets (or replaces, upsert-style) the
 * operator's ground-truth verdict for a single signal fire, keyed by
 * (signal_kind, anchor_uuid). These labels are the training data for tuning
 * the struggle-scoring heuristics.
 */
const postSignalJudgment = createRoute({
  method: 'post',
  path: '/sessions/{id}/signals/judge',
  tags: ['Triage'],
  summary: 'Set or replace the ground-truth judgment for a single signal fire',
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: { 'application/json': { schema: JudgmentBodySchema } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: SignalLabelSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body',
    },
  },
})

const DeleteBodySchema = z.object({
  signal_kind: z.string(),
  anchor_uuid: z.string(),
})

/**
 * DELETE /sessions/:id/signals/judge — clears the ground-truth verdict for a
 * single signal fire (no-op if none was set), letting the operator un-label a
 * fire. Returns 204.
 */
const deleteSignalJudgment = createRoute({
  method: 'delete',
  path: '/sessions/{id}/signals/judge',
  tags: ['Triage'],
  summary: 'Clear the ground-truth judgment for a single signal fire',
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: { 'application/json': { schema: DeleteBodySchema } },
      required: true,
    },
  },
  responses: {
    204: { description: 'Cleared (or no-op if absent)' },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body',
    },
  },
})

/** Identity of one signal fire — the (kind, anchor uuid) pair that {@link fireKey} folds into a Map key for the in-memory label join. */
interface LabelKey {
  signal_kind: string
  anchor_uuid: string
}

/**
 * One signal fire enriched with its anchor-event timestamp and any operator
 * judgment — the per-fire row shape the `/signals` endpoint returns. `ts_ms`
 * and `judgment` are null when the anchor event has no timestamp / the fire
 * is unlabeled.
 */
interface SignalFireWithLabel {
  kind: string
  anchor_uuid: string
  evidence: StruggleEvidence
  ts_ms: number | null
  judgment: SignalLabelJudgment | null
}

/**
 * Forensic ranking surface — sorts recent sessions by their struggle score
 * so the operator can pick the most problematic ones to inspect. Compute is
 * server-side because the dashboard would otherwise have to fetch every
 * session's full events payload just to score it, which scales poorly.
 *
 * Also exposes per-fire detail at `/sessions/:id/signals` for ground-truth
 * labeling.
 */
export function triageRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const findSignalLabelsForSession = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: TriageSignalLabelRowSchema,
    sql: `SELECT signal_kind, anchor_uuid, judgment
          FROM signal_labels
          WHERE session_id = $session_id`,
  })

  // One defineQuery handle per range shape — the `WHERE ${dateClause}`
  // fragment varies across 5 fixed SQL expressions (most reference
  // SQLite's `DATETIME('now', ...)` which can't be parameterised), so
  // per-shape handles are the right pattern per database-access.md's
  // "Dynamic SQL" section. Projection columns and the LIMIT are shared.
  const SessionListParamsSchema = z.object({ limit: z.number().int() })
  const SESSION_LIST_COLUMNS = 'session_id, cwd, started_at, ended_at'

  const findRecentSessionsByRange: Record<
    RangePreset,
    ReturnType<
      typeof defineQuery<
        typeof SessionListParamsSchema,
        typeof SessionTimespanRowSchema
      >
    >
  > = {
    today: defineQuery({
      db,
      params: SessionListParamsSchema,
      result: SessionTimespanRowSchema,
      sql: `SELECT ${SESSION_LIST_COLUMNS} FROM sessions
            WHERE DATE(started_at, 'localtime') = DATE('now', 'localtime')
            ORDER BY started_at DESC LIMIT $limit`,
    }),
    '24h': defineQuery({
      db,
      params: SessionListParamsSchema,
      result: SessionTimespanRowSchema,
      sql: `SELECT ${SESSION_LIST_COLUMNS} FROM sessions
            WHERE started_at >= DATETIME('now', '-24 hours')
            ORDER BY started_at DESC LIMIT $limit`,
    }),
    '7d': defineQuery({
      db,
      params: SessionListParamsSchema,
      result: SessionTimespanRowSchema,
      sql: `SELECT ${SESSION_LIST_COLUMNS} FROM sessions
            WHERE started_at >= DATETIME('now', '-7 days')
            ORDER BY started_at DESC LIMIT $limit`,
    }),
    '30d': defineQuery({
      db,
      params: SessionListParamsSchema,
      result: SessionTimespanRowSchema,
      sql: `SELECT ${SESSION_LIST_COLUMNS} FROM sessions
            WHERE started_at >= DATETIME('now', '-30 days')
            ORDER BY started_at DESC LIMIT $limit`,
    }),
    all: defineQuery({
      db,
      params: SessionListParamsSchema,
      result: SessionTimespanRowSchema,
      sql: `SELECT ${SESSION_LIST_COLUMNS} FROM sessions
            ORDER BY started_at DESC LIMIT $limit`,
    }),
  }

  const upsertSignalJudgment = defineWrite({
    db,
    params: SignalLabelRowInsertSchema,
    sql: `INSERT INTO signal_labels (session_id, signal_kind, anchor_uuid, judgment, judged_at, notes)
          VALUES ($session_id, $signal_kind, $anchor_uuid, $judgment, $judged_at, $notes)
          ON CONFLICT(session_id, signal_kind, anchor_uuid) DO UPDATE SET
            judgment = excluded.judgment,
            judged_at = excluded.judged_at,
            notes = excluded.notes`,
  })

  const deleteSignalJudgmentRow = defineWrite({
    db,
    params: z.object({
      session_id: z.string(),
      signal_kind: z.string(),
      anchor_uuid: z.string(),
    }),
    sql: `DELETE FROM signal_labels
          WHERE session_id = $session_id
            AND signal_kind = $signal_kind
            AND anchor_uuid = $anchor_uuid`,
  })

  app.openapi(getTriageSessions, async (context) => {
    const { range, limit } = context.req.valid('query')
    const sessions = findRecentSessionsByRange[range].all({ limit })

    const ranked: Array<{
      row: SessionTimespanRow
      score: StruggleScore
      scorePerHour: number
    }> = []
    for (const row of sessions) {
      const result = await readSession(db, row.session_id)
      if (!result) continue
      const score = scoreSessionStruggle(result.events)
      if (score.total < 1) continue
      const hours = durationHours(row.started_at, row.ended_at)
      const scorePerHour =
        hours === null ? 0 : score.total / Math.max(hours, MIN_HOURS_FOR_RATE)
      ranked.push({ row, score, scorePerHour })
    }

    ranked.sort((first, second) => second.scorePerHour - first.scorePerHour)

    return context.json(
      {
        sessions: ranked.map(({ row, score, scorePerHour }) => ({
          session_id: row.session_id,
          cwd: row.cwd,
          started_at: row.started_at,
          ended_at: row.ended_at,
          score: score.total,
          score_per_hour: Number(scorePerHour.toFixed(2)),
          by_kind: score.byKind as Record<StruggleSignalKind, number>,
        })),
        scanned: sessions.length,
      },
      200,
    )
  })

  app.openapi(getSessionSignals, async (context) => {
    const { id } = context.req.valid('param')
    const result = await readSession(db, id)
    if (!result) return context.json({ error: 'session JSONL not found' }, 404)

    // Index events by uuid for the ts_ms lookup. Per-fire rows want the
    // timestamp of the anchor event so the UI can show "12:34" instead of
    // raw uuids; the engine doesn't carry ts_ms on the signal payload.
    const tsByUuid = new Map<string, number>()
    for (const event of result.events) {
      if (typeof event.uuid === 'string' && typeof event.ts_ms === 'number') {
        tsByUuid.set(event.uuid, event.ts_ms)
      }
    }

    const score = scoreSessionStruggle(result.events)

    // Pull every label row for this session in one query, key by (kind, uuid).
    const labelRows = findSignalLabelsForSession.all({ session_id: id })
    const judgmentByKey = new Map<string, SignalLabelJudgment>()
    for (const row of labelRows) {
      const parsed = SignalLabelJudgmentSchema.safeParse(row.judgment)
      if (parsed.success) {
        judgmentByKey.set(
          fireKey({
            signal_kind: row.signal_kind,
            anchor_uuid: row.anchor_uuid,
          }),
          parsed.data,
        )
      }
    }

    const fires: SignalFireWithLabel[] = score.events.map(
      (signal: StruggleSignalEvent) => {
        const anchor = signal.uuid ?? ''
        const timestamp = anchor === '' ? null : (tsByUuid.get(anchor) ?? null)
        const key = fireKey({ signal_kind: signal.kind, anchor_uuid: anchor })
        return {
          kind: signal.kind,
          anchor_uuid: anchor,
          evidence: signal.evidence,
          ts_ms: timestamp,
          judgment: judgmentByKey.get(key) ?? null,
        }
      },
    )

    return context.json({ session_id: id, signals: fires }, 200)
  })

  app.openapi(postSignalJudgment, (context) => {
    const { id } = context.req.valid('param')
    const body = context.req.valid('json')
    const judgedAt = nowIso()
    upsertSignalJudgment.runInTransaction({
      session_id: id,
      signal_kind: body.signal_kind,
      anchor_uuid: body.anchor_uuid,
      judgment: body.judgment,
      judged_at: judgedAt,
      notes: body.notes ?? null,
    })
    return context.json(
      {
        session_id: id,
        signal_kind: body.signal_kind,
        anchor_uuid: body.anchor_uuid,
        judgment: body.judgment,
        judged_at: judgedAt,
        notes: body.notes ?? null,
      },
      200,
    )
  })

  app.openapi(deleteSignalJudgment, (context) => {
    const { id } = context.req.valid('param')
    const body = context.req.valid('json')
    deleteSignalJudgmentRow.runInTransaction({
      session_id: id,
      signal_kind: body.signal_kind,
      anchor_uuid: body.anchor_uuid,
    })
    return context.body(null, 204)
  })

  return app
}

/**
 * Composite key for a signal fire — used for the in-memory label join.
 * Uses a null byte separator instead of `|` because `signal_kind` is typed
 * as `z.string()` and could in principle contain any byte; a separator
 * that can't appear in either component avoids ambiguity. `\0` is never
 * a legal character in either signal kind constants or in event uuids.
 */
function fireKey(opts: LabelKey): string {
  return `${opts.signal_kind}\0${opts.anchor_uuid}`
}
