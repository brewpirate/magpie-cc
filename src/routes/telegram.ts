import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { execWrite } from '../db'
import { ErrorSchema, OkSchema } from '../lib/openapi_schemas'
import { sendMessage } from '../lib/telegram_bot'
import { processUpdate } from '../lib/telegram_handler'

const TelegramStatusResponse = z.object({
  enabled: z.boolean(),
  chat_id_masked: z.string().nullable(),
  webhook_url: z.string().nullable(),
  last_seen: z.string().nullable(),
})

const postWebhook = createRoute({
  method: 'post',
  path: '/webhook',
  tags: ['Telegram'],
  summary: 'Receive Telegram bot updates via webhook',
  request: {
    body: {
      content: { 'application/json': { schema: z.record(z.unknown()) } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Bad body',
    },
    403: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid secret',
    },
  },
})

const getStatus = createRoute({
  method: 'get',
  path: '/status',
  tags: ['Telegram'],
  summary: 'Telegram integration status',
  responses: {
    200: {
      content: { 'application/json': { schema: TelegramStatusResponse } },
      description: 'OK',
    },
  },
})

const postTest = createRoute({
  method: 'post',
  path: '/test',
  tags: ['Telegram'],
  summary: 'Send a test message via Telegram',
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not configured',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Send failed',
    },
  },
})

const postDisable = createRoute({
  method: 'post',
  path: '/disable',
  tags: ['Telegram'],
  summary: 'Disable Telegram integration and remove webhook',
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
  },
})

export function telegramRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(postWebhook, async (c) => {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET
    if (secret) {
      const header = c.req.header('X-Telegram-Bot-Api-Secret-Token')
      if (header !== secret) return c.json({ error: 'forbidden' }, 403)
    }
    const body = c.req.valid('json')
    processUpdate(
      db,
      body as unknown as Parameters<typeof processUpdate>[1],
    ).catch((_e) => {})
    return c.json({ ok: true as const }, 200)
  })

  app.openapi(getStatus, (c) => {
    const chatRow = db
      .prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`)
      .get() as { value: string } | null
    const webhookRow = db
      .prepare(`SELECT value FROM telegram_state WHERE key='webhook_url'`)
      .get() as { value: string } | null
    const lastSeenRow = db
      .prepare(`SELECT value FROM telegram_state WHERE key='last_seen'`)
      .get() as { value: string } | null
    const chatId = chatRow?.value ?? null
    return c.json(
      {
        enabled: !!(process.env.TELEGRAM_BOT_TOKEN && chatId),
        chat_id_masked: chatId ? `***${chatId.slice(-4)}` : null,
        webhook_url: webhookRow?.value ?? null,
        last_seen: lastSeenRow?.value ?? null,
      },
      200,
    )
  })

  app.openapi(postTest, async (c) => {
    const token = process.env.TELEGRAM_BOT_TOKEN
    const chatRow = db
      .prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`)
      .get() as { value: string } | null
    if (!(token && chatRow?.value))
      return c.json({ error: 'Telegram not configured' }, 400)
    try {
      await sendMessage(
        token,
        chatRow.value,
        '✅ Command Centre — test message',
      )
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  app.openapi(postDisable, async (c) => {
    const token = process.env.TELEGRAM_BOT_TOKEN
    if (token) {
      const { deleteWebhook } = await import('../lib/telegram_bot')
      await deleteWebhook(token).catch(() => {})
    }
    execWrite(db, () => {
      db.prepare(
        `DELETE FROM telegram_state WHERE key IN ('chat_id','webhook_url','webhook_secret','last_seen')`,
      ).run()
    })
    return c.json({ ok: true as const }, 200)
  })

  return app
}
