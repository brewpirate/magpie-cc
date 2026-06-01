import {
  ErrorSchema,
  errorMessage,
  InboxMessageSchema,
  nowIso,
  OkSchema,
  randomUUIDv7,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import {
  CountRowSchema,
  createFindRunningTaskForSession,
} from '../lib/queries/common'

/** Path-param schema for the `{id}` message-identifier routes. */
const MsgIdParam = z.object({ id: z.string() })

/**
 * GET / — lists inbox messages (unread first) and the unread count for the
 * dashboard's inbox badge. The optional `?unread=true` filter returns only
 * unread messages.
 */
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

/**
 * POST / — lets a running task post an agent-to-user message (a question or
 * status update) into the inbox. Returns the generated message id so the task
 * can correlate a later reply.
 */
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
            // Required: ops_inbox.session_id is NOT NULL at the DB layer.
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

/**
 * POST /{id}/read — flags a message as read so it drops out of the unread
 * count and sorts below unread messages. 404 if the message doesn't exist.
 */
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

/**
 * POST /{id}/reply — sends the operator's reply text into the task that posted
 * the message, via the dispatcher's message-injection seam. The `replied` flag
 * reports whether a running task was found to receive it; 404 if the message
 * itself is missing.
 */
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

/**
 * DELETE /{id} — removes an inbox message permanently. 404 if no message with
 * that id exists.
 */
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

/**
 * HTTP route group for `/api/inbox` — messages a running task can post for
 * the operator (questions, status updates) plus the operator's replies.
 * Backed by `ops_inbox`; injects message events into the dispatcher so the
 * spawned task picks up replies on its next tick.
 */
export function inboxRouter(
  db: SqliteAdapter,
  dispatcher: Dispatcher,
): OpenAPIHono {
  const app = new OpenAPIHono()

  // The inbox list query has two shapes (with/without unread filter). Per the
  // database-access.md "Dynamic SQL" rule, two static defineQuery handles
  // (one per shape) replace the previous template-interpolation. The JOIN
  // duplication is the price of static SQL — kept tight via a shared
  // `INBOX_LIST_COLUMNS` constant.
  const INBOX_LIST_COLUMNS = `i.*, s.title AS session_title`
  const INBOX_LIST_FROM = `FROM ops_inbox i LEFT JOIN sessions s ON s.session_id = i.session_id`
  const INBOX_LIST_TAIL = `ORDER BY i.read ASC, i.created_at DESC LIMIT 100`

  const listInboxAll = defineQuery({
    db,
    params: z.object({}),
    result: InboxMessageSchema,
    sql: `SELECT ${INBOX_LIST_COLUMNS} ${INBOX_LIST_FROM} ${INBOX_LIST_TAIL}`,
  })

  const listInboxUnread = defineQuery({
    db,
    params: z.object({}),
    result: InboxMessageSchema,
    sql: `SELECT ${INBOX_LIST_COLUMNS} ${INBOX_LIST_FROM} WHERE i.read = 0 ${INBOX_LIST_TAIL}`,
  })

  const insertInboxMessage = defineWrite({
    db,
    params: z.object({
      message_id: z.string(),
      session_id: z.string(),
      body: z.string(),
      created_at: z.iso.datetime(),
    }),
    sql: `INSERT INTO ops_inbox (message_id, session_id, body, read, created_at)
          VALUES ($message_id, $session_id, $body, 0, $created_at)`,
  })

  const markInboxRead = defineWrite({
    db,
    params: z.object({ id: z.string() }),
    sql: 'UPDATE ops_inbox SET read=1 WHERE message_id=$id',
  })

  const deleteInboxMessage = defineWrite({
    db,
    params: z.object({ id: z.string() }),
    sql: 'DELETE FROM ops_inbox WHERE message_id=$id',
  })

  const countUnread = defineQuery({
    db,
    params: z.object({}),
    result: CountRowSchema,
    sql: 'SELECT COUNT(*) AS count FROM ops_inbox WHERE read=0',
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

  app.openapi(getInbox, (context) => {
    const { unread } = context.req.valid('query')
    let messages: z.infer<typeof InboxMessageSchema>[]
    try {
      messages =
        unread === 'true' ? listInboxUnread.all({}) : listInboxAll.all({})
    } catch (err) {
      return context.json(
        {
          error: `ops_inbox row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    const unread_count = countUnread.one({})?.count ?? 0
    return context.json({ messages, unread_count }, 200)
  })

  app.openapi(createMessage, (context) => {
    const { session_id, body } = context.req.valid('json')
    const messageId = randomUUIDv7()
    insertInboxMessage.runInTransaction({
      message_id: messageId,
      session_id,
      body,
      created_at: nowIso(),
    })
    return context.json({ message_id: messageId }, 201)
  })

  app.openapi(markRead, (context) => {
    const { id } = context.req.valid('param')
    if (!inboxExists.one({ id }))
      return context.json({ error: 'not found' }, 404)
    markInboxRead.runInTransaction({ id })
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(replyMessage, (context) => {
    const { id } = context.req.valid('param')
    const message = findInboxSession.one({ id })
    if (!message) return context.json({ error: 'not found' }, 404)
    const { text } = context.req.valid('json')
    const task = findRunningTaskForSession.one({
      session_id: message.session_id,
    })
    let replied = false
    if (task) {
      dispatcher.injectMessage(task.task_id, text)
      replied = true
    }
    return context.json({ replied }, 200)
  })

  app.openapi(deleteMessage, (context) => {
    const { id } = context.req.valid('param')
    if (!inboxExists.one({ id }))
      return context.json({ error: 'not found' }, 404)
    deleteInboxMessage.runInTransaction({ id })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
