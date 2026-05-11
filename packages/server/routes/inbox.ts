import type { Database } from 'bun:sqlite'
import { ErrorSchema, InboxMessageSchema, OkSchema } from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { randomUUID } from 'crypto'
import { defineQuery, execWrite } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import {
  CountRowSchema,
  createFindRunningTaskForSession,
} from '../lib/queries/common'

const MsgIdParam = z.object({ id: z.string() })

const getInbox = createRoute({
  method: 'get',
  path: '/',
  tags: ['Inbox'],
  summary: 'List inbox messages',
  request: {
    query: z.object({ unread: z.enum(['true', 'false']).optional() }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            messages: z.array(InboxMessageSchema),
            unread_count: z.number(),
          }),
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

const createMessage = createRoute({
  method: 'post',
  path: '/',
  tags: ['Inbox'],
  summary: 'Post an agent-to-user inbox message',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            // ops_inbox.session_id is NOT NULL at the DB layer — match
            // the constraint at the request boundary instead of letting an
            // INSERT fail at SQLITE_CONSTRAINT time.
            session_id: z.string(),
            body: z.string().min(1),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      content: {
        'application/json': { schema: z.object({ message_id: z.string() }) },
      },
      description: 'Created',
    },
  },
})

const markRead = createRoute({
  method: 'post',
  path: '/{id}/read',
  tags: ['Inbox'],
  summary: 'Mark a message as read',
  request: { params: MsgIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const replyMessage = createRoute({
  method: 'post',
  path: '/{id}/reply',
  tags: ['Inbox'],
  summary: 'Send a user reply into the running task',
  request: {
    params: MsgIdParam,
    body: {
      content: {
        'application/json': { schema: z.object({ text: z.string().min(1) }) },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ replied: z.boolean() }) },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Message or running task not found',
    },
  },
})

const deleteMessage = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Inbox'],
  summary: 'Delete an inbox message',
  request: { params: MsgIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

export function inboxRouter(db: Database, dispatcher: Dispatcher) {
  const app = new OpenAPIHono()

  // The inbox list query has two shapes (with/without unread filter) and a
  // synthetic `session_title` column from a LEFT JOIN — the InboxMessageSchema
  // domain schema is the right boundary check, so we keep raw SQL and parse
  // through that schema. Two static defineQuery handles instead would mean
  // duplicating the JOIN.
  const countUnread = defineQuery({
    db,
    params: z.object({}),
    result: CountRowSchema,
    sql: 'SELECT COUNT(*) AS n FROM ops_inbox WHERE read=0',
  })

  const inboxExists = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: z.object({ message_id: z.string() }),
    sql: 'SELECT message_id FROM ops_inbox WHERE message_id = $id',
  })

  const findInboxSession = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: z.object({ session_id: z.string() }),
    sql: 'SELECT session_id FROM ops_inbox WHERE message_id = $id',
  })

  const findRunningTaskForSession = createFindRunningTaskForSession(db)

  app.openapi(getInbox, (c) => {
    const { unread } = c.req.valid('query')
    let messages: z.infer<typeof InboxMessageSchema>[]
    try {
      messages = z.array(InboxMessageSchema).parse(
        db
          .prepare(`
        SELECT i.*, s.title AS session_title
        FROM ops_inbox i LEFT JOIN sessions s ON s.session_id = i.session_id
        ${unread === 'true' ? 'WHERE i.read = 0' : ''}
        ORDER BY i.read ASC, i.created_at DESC LIMIT 100
      `)
          .all(),
      )
    } catch (err) {
      return c.json(
        {
          error: `ops_inbox row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }
    const unread_count = countUnread.one({})?.n ?? 0
    return c.json({ messages, unread_count }, 200)
  })

  app.openapi(createMessage, async (c) => {
    const { session_id, body } = c.req.valid('json')
    const messageId = randomUUID()
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO ops_inbox (message_id, session_id, body, read, created_at) VALUES (?,?,?,0,?)`,
      ).run(messageId, session_id, body, new Date().toISOString())
    })
    return c.json({ message_id: messageId }, 201)
  })

  app.openapi(markRead, (c) => {
    const { id } = c.req.valid('param')
    if (!inboxExists.one({ id })) return c.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      db.prepare(`UPDATE ops_inbox SET read=1 WHERE message_id=?`).run(id)
    })
    return c.json({ ok: true as const }, 200)
  })

  app.openapi(replyMessage, async (c) => {
    const { id } = c.req.valid('param')
    const msg = findInboxSession.one({ id })
    if (!msg) return c.json({ error: 'not found' }, 404)
    const { text } = c.req.valid('json')
    let replied = false
    if (msg.session_id) {
      const task = findRunningTaskForSession.one({
        session_id: msg.session_id,
      })
      if (task) {
        dispatcher.injectMessage(task.task_id, text)
        replied = true
      }
    }
    return c.json({ replied }, 200)
  })

  app.openapi(deleteMessage, (c) => {
    const { id } = c.req.valid('param')
    if (!inboxExists.one({ id })) return c.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      db.prepare(`DELETE FROM ops_inbox WHERE message_id=?`).run(id)
    })
    return c.json({ ok: true as const }, 200)
  })

  return app
}
