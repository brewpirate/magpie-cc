import type { Database } from 'bun:sqlite'
import { execWrite } from '../db'
import { type InlineKeyboard, sendMessage } from './telegram_bot'

const NOTIFY_TYPES = new Set(
  (process.env.CC_TELEGRAM_NOTIFY ?? 'decisions,inbox,tasks')
    .split(',')
    .map((s) => s.trim()),
)

function getTelegramConfig(
  db: Database,
): { token: string; chatId: string } | null {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const row = db
    .prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`)
    .get() as { value: string } | null
  if (!(token && row?.value)) return null
  return { token, chatId: row.value }
}

function recordSent(
  db: Database,
  type: string,
  refId: string,
  chatId: string,
  msgId: number,
): void {
  execWrite(db, () => {
    db.prepare(`
      INSERT OR IGNORE INTO notification_log (type, ref_id, chat_id, telegram_msg_id, sent_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(type, refId, chatId, msgId, new Date().toISOString())
  })
}

// Throttle: max 1 message per 100ms (Telegram limit: 30/s)
async function throttledSend(
  db: Database,
  token: string,
  chatId: string,
  type: string,
  refId: string,
  text: string,
  inline_keyboard?: InlineKeyboard,
): Promise<void> {
  try {
    const result = await sendMessage(
      token,
      chatId,
      text,
      inline_keyboard ? { inline_keyboard } : undefined,
    )
    recordSent(db, type, refId, chatId, result.message_id)
  } catch (_e) {}
  await new Promise((r) => setTimeout(r, 100))
}

export async function runNotifier(db: Database): Promise<void> {
  const cfg = getTelegramConfig(db)
  if (!cfg) return
  const { token, chatId } = cfg

  // Pending decisions
  if (NOTIFY_TYPES.has('decisions')) {
    const decisions = db
      .prepare(`
      SELECT d.decision_id, d.prompt, s.title AS session_title
      FROM ops_decisions d
      LEFT JOIN sessions s ON s.session_id = d.session_id
      WHERE d.status = 'pending'
        AND NOT EXISTS (
          SELECT 1 FROM notification_log
          WHERE type='decision' AND ref_id=d.decision_id AND chat_id=?
        )
      LIMIT 5
    `)
      .all(chatId) as Array<{
      decision_id: string
      prompt: string
      session_title: string | null
    }>

    for (const d of decisions) {
      const sessionLine = d.session_title
        ? `\n_Session: ${d.session_title}_`
        : ''
      const p = d.decision_id.slice(0, 8)
      await throttledSend(
        db,
        token,
        chatId,
        'decision',
        d.decision_id,
        `❓ *Decision needed*\n\n${d.prompt}${sessionLine}`,
        [
          [
            { text: '✓ Answer yes', callback_data: `answer:${p}:yes` },
            { text: '✗ Dismiss', callback_data: `dismiss:${p}` },
          ],
        ],
      )
    }
  }

  // Unread inbox
  if (NOTIFY_TYPES.has('inbox')) {
    const messages = db
      .prepare(`
      SELECT i.message_id, i.body, s.title AS session_title
      FROM ops_inbox i
      LEFT JOIN sessions s ON s.session_id = i.session_id
      WHERE i.read = 0
        AND NOT EXISTS (
          SELECT 1 FROM notification_log
          WHERE type='inbox' AND ref_id=i.message_id AND chat_id=?
        )
      LIMIT 5
    `)
      .all(chatId) as Array<{
      message_id: string
      body: string
      session_title: string | null
    }>

    for (const m of messages) {
      const sessionLine = m.session_title
        ? `\n_Session: ${m.session_title}_`
        : ''
      await throttledSend(
        db,
        token,
        chatId,
        'inbox',
        m.message_id,
        `📬 *Inbox*\n\n${m.body}${sessionLine}`,
      )
    }
  }

  // Task completions and failures
  if (NOTIFY_TYPES.has('tasks')) {
    const tasks = db
      .prepare(`
      SELECT task_id, title, status, consecutive_failures
      FROM ops_tasks
      WHERE status IN ('completed', 'failed')
        AND ended_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM notification_log
          WHERE type='task_' || status AND ref_id=task_id AND chat_id=?
            AND (snoozed_until IS NULL OR snoozed_until < datetime('now'))
        )
      ORDER BY ended_at DESC LIMIT 5
    `)
      .all(chatId) as Array<{
      task_id: string
      title: string
      status: string
      consecutive_failures: number
    }>

    for (const t of tasks) {
      const icon = t.status === 'completed' ? '✅' : '❌'
      const extra =
        t.status === 'failed' && t.consecutive_failures > 1
          ? ` (×${t.consecutive_failures} failures)`
          : ''
      const p = t.task_id.slice(0, 8)
      const buttons: InlineKeyboard =
        t.status === 'failed'
          ? [
              [
                { text: '↻ Re-run', callback_data: `rerun:${p}` },
                { text: '✗ Dismiss', callback_data: `dismiss_task:${p}` },
              ],
            ]
          : [[{ text: '✗ Dismiss', callback_data: `dismiss_task:${p}` }]]
      await throttledSend(
        db,
        token,
        chatId,
        `task_${t.status}`,
        t.task_id,
        `${icon} *${t.status === 'completed' ? 'Done' : 'Failed'}:* ${t.title}${extra}`,
        buttons,
      )
    }

    // Awaiting approval
    const awaiting = db
      .prepare(`
      SELECT task_id, title
      FROM ops_tasks
      WHERE status = 'awaiting_approval'
        AND NOT EXISTS (
          SELECT 1 FROM notification_log
          WHERE type='task_awaiting_approval' AND ref_id=task_id AND chat_id=?
            AND (snoozed_until IS NULL OR snoozed_until < datetime('now'))
        )
      ORDER BY created_at ASC LIMIT 5
    `)
      .all(chatId) as Array<{ task_id: string; title: string }>

    for (const t of awaiting) {
      const p = t.task_id.slice(0, 8)
      await throttledSend(
        db,
        token,
        chatId,
        'task_awaiting_approval',
        t.task_id,
        `🟡 *Approval needed:* ${t.title ?? p}`,
        [
          [
            { text: '✓ Approve', callback_data: `approve:${p}` },
            { text: 'Snooze 30m', callback_data: `snooze:${p}:30` },
            { text: '✗ Dismiss', callback_data: `dismiss_task:${p}` },
          ],
        ],
      )
    }
  }

  // Overdue schedules (next_fire_at > 5 min ago, still not fired)
  if (NOTIFY_TYPES.has('tasks')) {
    const overdue = db
      .prepare(`
      SELECT schedule_id, title, next_fire_at
      FROM ops_schedules
      WHERE enabled = 1
        AND next_fire_at IS NOT NULL
        AND next_fire_at < datetime('now', '-5 minutes')
        AND NOT EXISTS (
          SELECT 1 FROM notification_log
          WHERE type='schedule_overdue' AND ref_id=schedule_id AND chat_id=?
            AND (snoozed_until IS NULL OR snoozed_until < datetime('now'))
        )
      LIMIT 3
    `)
      .all(chatId) as Array<{
      schedule_id: string
      title: string
      next_fire_at: string
    }>

    for (const s of overdue) {
      const p = s.schedule_id.slice(0, 8)
      await throttledSend(
        db,
        token,
        chatId,
        'schedule_overdue',
        s.schedule_id,
        `⏰ *Schedule overdue:* ${s.title}\nWas due: ${s.next_fire_at}`,
        [
          [
            { text: 'Snooze 30m', callback_data: `snooze_sched:${p}:30` },
            { text: '✗ Dismiss', callback_data: `dismiss_sched:${p}` },
          ],
        ],
      )
    }
  }
}
