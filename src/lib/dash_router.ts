import type { Database } from 'bun:sqlite'
import { randomUUID } from 'crypto'
import { execWrite } from '../db'
import { enqueue } from './dispatcher'
import { sendMessage } from './telegram_bot'

// Resolve first 8+ chars of a UUID to full ID in a given table/column
function resolveId(
  db: Database,
  table: string,
  col: string,
  prefix: string,
): string | null {
  if (prefix.length < 6) return null
  const row = db
    .prepare(`SELECT ${col} FROM ${table} WHERE ${col} LIKE ? LIMIT 1`)
    .get(`${prefix}%`) as Record<string, string> | null
  return row?.[col] ?? null
}

export async function handleCommand(
  db: Database,
  token: string,
  chatId: string,
  text: string,
): Promise<void> {
  const parts = text.trim().split(/\s+/)
  const cmd = parts[0].toLowerCase()

  switch (cmd) {
    case '/start': {
      execWrite(db, () => {
        db.prepare(
          `INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('chat_id', ?, ?)`,
        ).run(chatId, new Date().toISOString())
      })
      await sendMessage(
        token,
        chatId,
        '✅ *Command Centre connected*\n\n' +
          'Commands:\n' +
          '/status — running tasks + pending decisions\n' +
          '/tasks — recent task list\n' +
          '/inbox — unread messages\n' +
          '/run {prompt} — create a new task\n' +
          '/answer {id} {text} — answer a decision\n' +
          '/dismiss {id} — dismiss a decision\n' +
          '/stop {id} — cancel a task\n' +
          '/stopall — emergency stop all tasks',
      )
      break
    }

    case '/status': {
      const running = (
        db
          .prepare(`SELECT COUNT(*) AS n FROM ops_tasks WHERE status='running'`)
          .get() as { n: number }
      ).n
      const pending = (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM ops_decisions WHERE status='pending'`,
          )
          .get() as { n: number }
      ).n
      const unread = (
        db
          .prepare(`SELECT COUNT(*) AS n FROM ops_inbox WHERE read=0`)
          .get() as { n: number }
      ).n
      await sendMessage(
        token,
        chatId,
        `📊 *Status*\n\n🔄 Running tasks: ${running}\n❓ Pending decisions: ${pending}\n📬 Unread inbox: ${unread}`,
      )
      break
    }

    case '/tasks': {
      const tasks = db
        .prepare(
          `SELECT task_id, title, status, started_at FROM ops_tasks ORDER BY created_at DESC LIMIT 5`,
        )
        .all() as Array<{
        task_id: string
        title: string
        status: string
        started_at: string | null
      }>
      if (!tasks.length) {
        await sendMessage(token, chatId, 'No tasks yet.')
        break
      }
      const icons: Record<string, string> = {
        pending: '⏳',
        running: '🔄',
        completed: '✅',
        failed: '❌',
        cancelled: '🚫',
      }
      const lines = tasks.map(
        (t) =>
          `${icons[t.status] ?? '•'} \`${t.task_id.slice(0, 8)}\` ${t.title}`,
      )
      await sendMessage(token, chatId, `*Recent tasks*\n\n${lines.join('\n')}`)
      break
    }

    case '/inbox': {
      const msgs = db
        .prepare(
          `SELECT message_id, body FROM ops_inbox WHERE read=0 ORDER BY created_at DESC LIMIT 5`,
        )
        .all() as Array<{ message_id: string; body: string }>
      if (!msgs.length) {
        await sendMessage(token, chatId, '📭 Inbox is empty.')
        break
      }
      const lines = msgs.map(
        (m) => `• \`${m.message_id.slice(0, 8)}\` ${m.body}`,
      )
      await sendMessage(token, chatId, `*Unread inbox*\n\n${lines.join('\n')}`)
      break
    }

    case '/answer': {
      const prefix = parts[1]
      const answer = parts.slice(2).join(' ')
      if (!(prefix && answer)) {
        await sendMessage(token, chatId, 'Usage: /answer {id} {text}')
        break
      }
      const id = resolveId(db, 'ops_decisions', 'decision_id', prefix)
      if (!id) {
        await sendMessage(token, chatId, `❌ Decision \`${prefix}\` not found.`)
        break
      }

      const dec = db
        .prepare(
          `SELECT status, session_id FROM ops_decisions WHERE decision_id=?`,
        )
        .get(id) as { status: string; session_id: string } | undefined
      if (!dec || dec.status !== 'pending') {
        await sendMessage(token, chatId, 'Decision already resolved.')
        break
      }

      // Inject into running task if available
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
      await sendMessage(token, chatId, `✅ Answered: _${answer}_`)
      break
    }

    case '/dismiss': {
      const prefix = parts[1]
      if (!prefix) {
        await sendMessage(token, chatId, 'Usage: /dismiss {id}')
        break
      }
      const id = resolveId(db, 'ops_decisions', 'decision_id', prefix)
      if (!id) {
        await sendMessage(token, chatId, `❌ Decision \`${prefix}\` not found.`)
        break
      }

      execWrite(db, () => {
        db.prepare(
          `UPDATE ops_decisions SET status='dismissed', answered_at=? WHERE decision_id=? AND status='pending'`,
        ).run(new Date().toISOString(), id)
      })
      await sendMessage(token, chatId, '✅ Dismissed.')
      break
    }

    case '/run': {
      const prompt = parts.slice(1).join(' ')
      if (!prompt) {
        await sendMessage(token, chatId, 'Usage: /run {prompt}')
        break
      }
      const taskId = randomUUID()
      execWrite(db, () => {
        db.prepare(
          `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at) VALUES (?, ?, ?, 'pending', ?)`,
        ).run(taskId, prompt.slice(0, 60), prompt, new Date().toISOString())
      })
      enqueue(db, taskId)
      await sendMessage(
        token,
        chatId,
        `🚀 Task created: \`${taskId.slice(0, 8)}\`\n_${prompt.slice(0, 100)}_`,
      )
      break
    }

    case '/stop': {
      const prefix = parts[1]
      if (!prefix) {
        await sendMessage(token, chatId, 'Usage: /stop {id}')
        break
      }
      const id = resolveId(db, 'ops_tasks', 'task_id', prefix)
      if (!id) {
        await sendMessage(token, chatId, `❌ Task \`${prefix}\` not found.`)
        break
      }

      const { emergencyStop } = await import('./dispatcher')
      emergencyStop(db, id)
      await sendMessage(token, chatId, `🛑 Task \`${prefix}\` stopped.`)
      break
    }

    case '/stopall': {
      const { emergencyStopAll } = await import('./dispatcher')
      emergencyStopAll(db)
      await sendMessage(token, chatId, '🛑 All tasks stopped.')
      break
    }

    default:
      await sendMessage(
        token,
        chatId,
        `Unknown command: ${cmd}\n\nSend /start for help.`,
      )
  }
}
