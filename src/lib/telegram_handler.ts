import type { Database } from 'bun:sqlite'
import { execWrite } from '../db'
import { handleCommand } from './dash_router'
import {
  answerCallbackQuery,
  getUpdates,
  type TelegramUpdate,
} from './telegram_bot'

function getConfig(db: Database): { token: string; chatId: string } | null {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const row = db
    .prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`)
    .get() as { value: string } | null
  if (!(token && row?.value)) return null
  return { token, chatId: row.value }
}

function getLastUpdateId(db: Database): number {
  const row = db
    .prepare(`SELECT value FROM telegram_state WHERE key='last_update_id'`)
    .get() as { value: string } | null
  return row ? parseInt(row.value, 10) : 0
}

function saveLastUpdateId(db: Database, id: number): void {
  execWrite(db, () => {
    db.prepare(
      `INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('last_update_id', ?, ?)`,
    ).run(String(id), new Date().toISOString())
  })
}

function resolveId(
  db: Database,
  table: string,
  col: string,
  prefix: string,
): string | null {
  const row = db
    .prepare(`SELECT ${col} FROM ${table} WHERE ${col} LIKE ? LIMIT 1`)
    .get(`${prefix}%`) as Record<string, string> | null
  return row?.[col] ?? null
}

async function handleCallbackQuery(
  db: Database,
  token: string,
  chatId: string,
  queryId: string,
  data: string,
): Promise<void> {
  const parts = data.split(':')
  const action = parts[0] ?? ''
  const prefix = parts[1] ?? ''
  const arg = parts[2]

  if (action === 'approve') {
    const id = resolveId(db, 'ops_tasks', 'task_id', prefix)
    if (!id) {
      await answerCallbackQuery(token, queryId, 'Task not found')
      return
    }
    const task = db
      .prepare(`SELECT status FROM ops_tasks WHERE task_id=?`)
      .get(id) as { status: string } | undefined
    if (task?.status !== 'awaiting_approval') {
      await answerCallbackQuery(token, queryId, 'Not awaiting approval')
      return
    }
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_tasks SET status='pending', approved_at=? WHERE task_id=?`,
      ).run(new Date().toISOString(), id)
    })
    const { enqueue } = await import('./dispatcher')
    enqueue(db, id)
    await answerCallbackQuery(token, queryId, '✓ Approved — task queued')
    return
  }

  if (action === 'rerun') {
    const id = resolveId(db, 'ops_tasks', 'task_id', prefix)
    if (!id) {
      await answerCallbackQuery(token, queryId, 'Task not found')
      return
    }
    const task = db
      .prepare(`SELECT status FROM ops_tasks WHERE task_id=?`)
      .get(id) as { status: string } | undefined
    if (task?.status !== 'failed') {
      await answerCallbackQuery(
        token,
        queryId,
        'Only failed tasks can be re-run',
      )
      return
    }
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_tasks SET status='pending', started_at=NULL, ended_at=NULL, session_id=NULL, output_summary=NULL WHERE task_id=?`,
      ).run(id)
    })
    const { enqueue } = await import('./dispatcher')
    enqueue(db, id)
    await answerCallbackQuery(token, queryId, '↻ Re-queued')
    return
  }

  if (action === 'dismiss') {
    const id = resolveId(db, 'ops_decisions', 'decision_id', prefix)
    if (!id) {
      await answerCallbackQuery(token, queryId, 'Decision not found')
      return
    }
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_decisions SET status='dismissed', answered_at=? WHERE decision_id=? AND status='pending'`,
      ).run(new Date().toISOString(), id)
    })
    await answerCallbackQuery(token, queryId, 'Dismissed')
    return
  }

  if (action === 'dismiss_task') {
    // Mark notification as "seen" by inserting a log entry — suppresses re-fire
    const id = resolveId(db, 'ops_tasks', 'task_id', prefix)
    if (id) {
      const task = db
        .prepare(`SELECT status FROM ops_tasks WHERE task_id=?`)
        .get(id) as { status: string } | undefined
      if (task) {
        execWrite(db, () => {
          db.prepare(
            `INSERT OR IGNORE INTO notification_log (type, ref_id, chat_id, sent_at) VALUES (?,?,?,?)`,
          ).run(
            `task_dismiss_${task.status}`,
            id,
            chatId,
            new Date().toISOString(),
          )
        })
      }
    }
    await answerCallbackQuery(token, queryId, 'Dismissed')
    return
  }

  if (action === 'dismiss_sched') {
    const id = resolveId(db, 'ops_schedules', 'schedule_id', prefix)
    if (id) {
      execWrite(db, () => {
        db.prepare(
          `INSERT OR IGNORE INTO notification_log (type, ref_id, chat_id, sent_at) VALUES ('schedule_overdue_dismissed',?,?,?)`,
        ).run(id, chatId, new Date().toISOString())
      })
    }
    await answerCallbackQuery(token, queryId, 'Dismissed')
    return
  }

  if (action === 'snooze' || action === 'snooze_sched') {
    const minutes = parseInt(arg ?? '30', 10)
    const until = new Date(Date.now() + minutes * 60 * 1000).toISOString()
    const table = action === 'snooze_sched' ? 'ops_schedules' : 'ops_tasks'
    const col = action === 'snooze_sched' ? 'schedule_id' : 'task_id'
    const notifType =
      action === 'snooze_sched' ? 'schedule_overdue' : 'task_awaiting_approval'
    const id = resolveId(db, table, col, prefix)
    if (id) {
      execWrite(db, () => {
        db.prepare(
          `UPDATE notification_log SET snoozed_until=? WHERE type=? AND ref_id=? AND chat_id=?`,
        ).run(until, notifType, id, chatId)
      })
    }
    await answerCallbackQuery(token, queryId, `Snoozed ${minutes}m`)
    return
  }

  if (action === 'answer') {
    // Inline yes answer from decision notification
    const id = resolveId(db, 'ops_decisions', 'decision_id', prefix)
    if (!id) {
      await answerCallbackQuery(token, queryId, 'Decision not found')
      return
    }
    const answer = arg ?? 'yes'
    const dec = db
      .prepare(
        `SELECT status, session_id FROM ops_decisions WHERE decision_id=?`,
      )
      .get(id) as { status: string; session_id: string } | undefined
    if (!dec || dec.status !== 'pending') {
      await answerCallbackQuery(token, queryId, 'Already resolved')
      return
    }
    const task = db
      .prepare(
        `SELECT task_id FROM ops_tasks WHERE session_id=? AND status='running' LIMIT 1`,
      )
      .get(dec.session_id) as { task_id: string } | undefined
    if (task) {
      const { injectMessage } = await import('./dispatcher')
      injectMessage(db, task.task_id, answer)
    }
    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_decisions SET status='answered', answer=?, answered_at=? WHERE decision_id=?`,
      ).run(answer, new Date().toISOString(), id)
    })
    await answerCallbackQuery(token, queryId, `✓ Answered: ${answer}`)
    return
  }

  await answerCallbackQuery(token, queryId, 'Unknown action')
}

export async function processUpdate(
  db: Database,
  update: TelegramUpdate,
): Promise<void> {
  const cfg = getConfig(db)
  if (!cfg) return

  // Handle inline button presses
  if (update.callback_query) {
    const cq = update.callback_query
    const chatId = String(cq.message?.chat.id ?? cfg.chatId)
    if (chatId !== cfg.chatId) return
    await handleCallbackQuery(
      db,
      cfg.token,
      chatId,
      cq.id,
      cq.data ?? '',
    ).catch((_e) => {})
    return
  }

  const msg = update.message
  if (!msg?.text) return

  // Record last seen
  execWrite(db, () => {
    db.prepare(
      `INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('last_seen', ?, ?)`,
    ).run(new Date().toISOString(), new Date().toISOString())
  })

  // Only accept messages from the configured chat
  if (String(msg.chat.id) !== cfg.chatId) {
    return
  }

  if (msg.text.startsWith('/')) {
    await handleCommand(db, cfg.token, cfg.chatId, msg.text).catch((_e) => {})
  }
}

// Long-poll loop — runs when no webhook is configured
export async function startLongPoll(db: Database): Promise<void> {
  const webhookRow = db
    .prepare(`SELECT value FROM telegram_state WHERE key='webhook_url'`)
    .get() as { value: string } | null
  if (webhookRow?.value) return // webhook configured — don't long-poll

  const cfg = getConfig(db)
  if (!cfg) return

  let offset = getLastUpdateId(db) + 1

  while (true) {
    try {
      const updates = await getUpdates(cfg.token, offset)
      for (const update of updates) {
        await processUpdate(db, update)
        offset = update.update_id + 1
      }
      if (updates.length) saveLastUpdateId(db, offset - 1)
    } catch (_e) {
      await new Promise((r) => setTimeout(r, 5000))
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
}
