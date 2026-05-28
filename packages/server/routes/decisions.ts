import {
  AnswerBody,
  DecisionSchema,
  ErrorSchema,
  errorMessage,
  nowIso,
  OkSchema,
  OpsDecisionRowSchema,
  randomUUIDv7,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import { createFindRunningTaskForSession } from '../lib/queries/common'

/** Path-param schema for the `{id}` decision-identifier routes. */
const DecisionIdParam = z.object({ id: z.string() })

/**
 * GET / — lists decisions filtered by status (defaults to `pending`). Powers
 * the dashboard's decisions panel, where the operator answers or dismisses
 * prompts raised by running tasks.
 */
const getDecisions = createRoute({
  method: 'get',
  path: '/',
  tags: ['Decisions'],
  summary: 'List decisions by status',
  request: {
    query: z.object({
      status: z
        .enum(['pending', 'answered', 'dismissed'])
        .optional()
        .default('pending'),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ decisions: z.array(DecisionSchema) }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * POST / — raises a new human-in-the-loop decision request from a running
 * task. Idempotent on `(session_id, prompt)`: a duplicate POST returns the
 * existing decision with `created: false` so a retrying task doesn't fan out
 * multiple identical prompts.
 */
const createDecision = createRoute({
  method: 'post',
  path: '/',
  tags: ['Decisions'],
  summary: 'Create a decision (idempotent via session_id+prompt)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            // ops_decisions.session_id is NOT NULL at the DB layer — match
            // the constraint at the request boundary instead of letting an
            // INSERT fail at SQLITE_CONSTRAINT time.
            session_id: z.string(),
            prompt: z.string().min(1),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ decision_id: z.string(), created: z.boolean() }),
        },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Conflict row missing (should not occur)',
    },
  },
})

/**
 * POST /{id}/answer — records the operator's answer to a pending decision and
 * injects that answer back into the running task via the dispatcher so the
 * spawned session resumes. The response's `injected` flag reports whether a
 * running task was found to receive it. 400 if already resolved, 404 if absent.
 */
const answerDecision = createRoute({
  method: 'post',
  path: '/{id}/answer',
  tags: ['Decisions'],
  summary: 'Answer a pending decision',
  request: {
    params: DecisionIdParam,
    body: {
      content: { 'application/json': { schema: AnswerBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ ok: z.boolean(), injected: z.boolean() }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Already resolved',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * POST /{id}/dismiss — marks a pending decision as dismissed without
 * answering it (the operator declines to respond). 400 if the decision was
 * already answered or dismissed, 404 if it doesn't exist.
 */
const dismissDecision = createRoute({
  method: 'post',
  path: '/{id}/dismiss',
  tags: ['Decisions'],
  summary: 'Dismiss a pending decision',
  request: { params: DecisionIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Already resolved',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * HTTP route group for human-in-the-loop decision requests raised by
 * running tasks. Backed by `ops_decisions`; injects the answer back into
 * the dispatcher so the spawned task resumes with the operator's reply.
 */
export function decisionsRouter(
  db: SqliteAdapter,
  dispatcher: Dispatcher,
): OpenAPIHono {
  const app = new OpenAPIHono()

  const DecisionIdRowSchema = z.object({ decision_id: z.string() })

  const findExistingDecision = defineQuery({
    db,
    params: z.object({
      session_id: z.string(),
      prompt: z.string(),
    }),
    result: DecisionIdRowSchema,
    sql: 'SELECT decision_id FROM ops_decisions WHERE session_id = $session_id AND prompt = $prompt',
  })

  const insertDecision = defineQuery({
    db,
    params: z.object({
      decision_id: z.string(),
      session_id: z.string(),
      prompt: z.string(),
      created_at: z.iso.datetime(),
    }),
    result: DecisionIdRowSchema,
    sql: `INSERT INTO ops_decisions (decision_id, session_id, prompt, status, created_at)
          VALUES ($decision_id, $session_id, $prompt, 'pending', $created_at)
          ON CONFLICT (session_id, prompt) DO NOTHING
          RETURNING decision_id`,
  })

  const findDecisionById = defineQuery({
    db,
    params: z.object({ decision_id: z.string() }),
    result: OpsDecisionRowSchema,
    sql: 'SELECT * FROM ops_decisions WHERE decision_id = $decision_id',
  })

  const findDecisionStatusById = defineQuery({
    db,
    params: z.object({ decision_id: z.string() }),
    result: z.object({ status: z.string() }),
    sql: 'SELECT status FROM ops_decisions WHERE decision_id = $decision_id',
  })

  const findRunningTaskForSession = createFindRunningTaskForSession(db)

  // Decisions list is keyed by status — one of three literal enum values.
  // Using a single defineQuery handle with `status` as a named param is
  // cleaner than one handle per status (no SQL variance, just bind value).
  const listDecisionsByStatus = defineQuery({
    db,
    params: z.object({ status: z.string() }),
    result: DecisionSchema,
    sql: `
      SELECT d.*, s.title AS session_title
      FROM ops_decisions d LEFT JOIN sessions s ON s.session_id = d.session_id
      WHERE d.status = $status ORDER BY d.created_at DESC LIMIT 100
    `,
  })

  const answerDecisionById = defineWrite({
    db,
    params: z.object({
      answer: z.string(),
      answered_at: z.iso.datetime(),
      decision_id: z.string(),
    }),
    sql: `UPDATE ops_decisions
          SET status='answered', answer=$answer, answered_at=$answered_at
          WHERE decision_id=$decision_id`,
  })

  const dismissDecisionById = defineWrite({
    db,
    params: z.object({
      answered_at: z.iso.datetime(),
      decision_id: z.string(),
    }),
    sql: `UPDATE ops_decisions
          SET status='dismissed', answered_at=$answered_at
          WHERE decision_id=$decision_id`,
  })

  app.openapi(getDecisions, (context) => {
    const { status } = context.req.valid('query')
    let decisions: z.infer<typeof DecisionSchema>[]
    try {
      decisions = listDecisionsByStatus.all({ status })
    } catch (err) {
      return context.json(
        {
          error: `ops_decisions row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ decisions }, 200)
  })

  app.openapi(createDecision, (context) => {
    const { session_id, prompt } = context.req.valid('json')
    const inserted = execWrite(db, () =>
      insertDecision.one({
        decision_id: randomUUIDv7(),
        session_id,
        prompt,
        created_at: nowIso(),
      }),
    )
    if (inserted)
      return context.json(
        { decision_id: inserted.decision_id, created: true },
        200,
      )
    const existing = findExistingDecision.one({
      session_id,
      prompt,
    })
    if (!existing) return context.json({ error: 'not found' }, 404)
    return context.json(
      { decision_id: existing.decision_id, created: false },
      200,
    )
  })

  app.openapi(answerDecision, (context) => {
    const { id } = context.req.valid('param')
    const decision = findDecisionById.one({ decision_id: id })
    if (!decision) return context.json({ error: 'not found' }, 404)
    if (decision.status !== 'pending')
      return context.json({ error: 'already resolved' }, 400)
    const { answer } = context.req.valid('json')
    const task = decision.session_id
      ? findRunningTaskForSession.one({ session_id: decision.session_id })
      : null
    if (task) dispatcher.injectMessage(task.task_id, answer)
    answerDecisionById.runInTransaction({
      answer,
      answered_at: nowIso(),
      decision_id: id,
    })
    return context.json({ ok: true, injected: Boolean(task) }, 200)
  })

  app.openapi(dismissDecision, (context) => {
    const { id } = context.req.valid('param')
    const decision = findDecisionStatusById.one({ decision_id: id })
    if (!decision) return context.json({ error: 'not found' }, 404)
    if (decision.status !== 'pending')
      return context.json({ error: 'already resolved' }, 400)
    dismissDecisionById.runInTransaction({
      answered_at: nowIso(),
      decision_id: id,
    })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
