// Raw Telegram Bot API wrapper — no SDK, fetch only.

export interface TelegramMessage {
  message_id: number
  chat: { id: number }
  text?: string
}

export interface TelegramUpdate {
  update_id: number
  message?: TelegramMessage
  callback_query?: { id: string; data?: string; message?: TelegramMessage }
}

export interface SendResult {
  ok: boolean
  result: { message_id: number }
}

async function tgFetch<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = (await res.json()) as {
    ok: boolean
    description?: string
    result: T
  }
  if (!data.ok)
    throw new Error(
      `Telegram ${method}: ${data.description ?? 'unknown error'}`,
    )
  return data.result
}

export interface InlineButton {
  text: string
  callback_data: string
}
export type InlineKeyboard = InlineButton[][]

export function sendMessage(
  token: string,
  chatId: string,
  text: string,
  opts?: { parse_mode?: string; inline_keyboard?: InlineKeyboard },
): Promise<{ message_id: number }> {
  const { inline_keyboard, ...rest } = opts ?? {}
  return tgFetch(token, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'Markdown',
    ...rest,
    ...(inline_keyboard ? { reply_markup: { inline_keyboard } } : {}),
  })
}

export function editMessage(
  token: string,
  chatId: string,
  messageId: number,
  text: string,
): Promise<unknown> {
  return tgFetch(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'Markdown',
  })
}

export function answerCallbackQuery(
  token: string,
  callbackQueryId: string,
  text?: string,
): Promise<unknown> {
  if (!text) return Promise.resolve(true)
  return tgFetch(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text,
  })
}

export function setWebhook(
  token: string,
  url: string,
  secret: string,
): Promise<unknown> {
  return tgFetch(token, 'setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
  })
}

export function deleteWebhook(token: string): Promise<unknown> {
  return tgFetch(token, 'deleteWebhook', { drop_pending_updates: true })
}

export function getMe(
  token: string,
): Promise<{ id: number; username: string; first_name: string }> {
  return tgFetch(token, 'getMe')
}

export function getUpdates(
  token: string,
  offset?: number,
): Promise<TelegramUpdate[]> {
  return tgFetch(token, 'getUpdates', {
    offset: offset ?? 0,
    timeout: 30,
    allowed_updates: ['message', 'callback_query'],
  })
}
