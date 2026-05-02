import type { Database } from 'bun:sqlite'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'fs'
import { join } from 'path'
import { execWrite } from '../db'
import { processHeartbeatLine } from './heartbeat'

const TMP_DIR = join(process.cwd(), '.tmp')
const PIDS_DIR = join(TMP_DIR, 'pids')
const LOGS_DIR = join(TMP_DIR, 'logs')
const QUEUE_DIR = join(TMP_DIR, 'queue')

for (const d of [PIDS_DIR, LOGS_DIR, QUEUE_DIR])
  mkdirSync(d, { recursive: true })

const MAX_CONCURRENT = parseInt(process.env.CC_MAX_CONCURRENT ?? '3', 10)

interface RunningTask {
  proc: ReturnType<typeof Bun.spawn>
  sessionId: string | null
  fenceDepth: number // tracks ``` nesting for heartbeat fence-awareness
}

const running = new Map<string, RunningTask>() // taskId → RunningTask
const queue: string[] = [] // pending taskIds waiting for a slot

function pidFile(taskId: string) {
  return join(PIDS_DIR, `${taskId}.pid`)
}
function logFile(taskId: string) {
  return join(LOGS_DIR, `${taskId}.stderr.log`)
}
function queueFile(sid: string) {
  return join(QUEUE_DIR, `${sid}.jsonl`)
}
function injectedFile(sid: string) {
  return join(QUEUE_DIR, `${sid}.injected`)
}

export function enqueue(db: Database, taskId: string): void {
  if (running.size < MAX_CONCURRENT) {
    spawnTask(db, taskId)
  } else {
    queue.push(taskId)
  }
}

function spawnTask(db: Database, taskId: string): void {
  const task = db
    .prepare(`SELECT * FROM ops_tasks WHERE task_id = ?`)
    .get(taskId) as
    | {
        task_id: string
        prompt: string
        cwd: string | null
        model: string | null
      }
    | undefined

  if (!task) return

  const args = ['claude', '--dangerously-skip-permissions', '-p', task.prompt]
  if (task.model) args.push('--model', task.model)

  const proc = Bun.spawn(args, {
    cwd: task.cwd ?? process.cwd(),
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })

  writeFileSync(pidFile(taskId), String(proc.pid))

  const entry: RunningTask = { proc, sessionId: null, fenceDepth: 0 }
  running.set(taskId, entry)

  execWrite(db, () => {
    db.prepare(
      `UPDATE ops_tasks SET status='running', started_at=? WHERE task_id=?`,
    ).run(new Date().toISOString(), taskId)
  })

  // Stdout reader
  ;(async () => {
    const decoder = new TextDecoder()
    let buf = ''
    for await (const chunk of proc.stdout) {
      buf += decoder.decode(chunk, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        processStdoutLine(db, taskId, entry, line)
      }
    }
    if (buf) processStdoutLine(db, taskId, entry, buf)
  })()

  // Stderr logger
  ;(async () => {
    const decoder = new TextDecoder()
    for await (const chunk of proc.stderr) {
      appendFileSync(logFile(taskId), decoder.decode(chunk))
    }
  })()

  // Wait for exit
  proc.exited.then((code) => {
    onTaskExit(db, taskId, code)
  })
}

function processStdoutLine(
  db: Database,
  taskId: string,
  entry: RunningTask,
  line: string,
): void {
  // Track fence depth for heartbeat
  if (line.trimStart().startsWith('```')) {
    entry.fenceDepth += entry.fenceDepth > 0 ? -1 : 1
  }

  // Try to extract session_id from JSONL lines
  if (!entry.sessionId) {
    try {
      const ev = JSON.parse(line) as { session_id?: string }
      if (ev.session_id) {
        entry.sessionId = ev.session_id
        execWrite(db, () => {
          db.prepare(`UPDATE ops_tasks SET session_id=? WHERE task_id=?`).run(
            ev.session_id as string,
            taskId,
          )
        })
      }
    } catch {
      /* non-JSON line */
    }
  }

  // Heartbeat parsing (only outside fences)
  if (entry.fenceDepth === 0 && entry.sessionId) {
    processHeartbeatLine(db, entry.sessionId, line)
  }
}

function onTaskExit(db: Database, taskId: string, code: number | null): void {
  running.delete(taskId)
  try {
    unlinkSync(pidFile(taskId))
  } catch {
    /* already gone */
  }

  const succeeded = code === 0
  execWrite(db, () => {
    const cur = db
      .prepare(`SELECT consecutive_failures FROM ops_tasks WHERE task_id=?`)
      .get(taskId) as { consecutive_failures: number } | undefined
    const failures = succeeded ? 0 : (cur?.consecutive_failures ?? 0) + 1
    db.prepare(`
      UPDATE ops_tasks
      SET status=?, ended_at=?, consecutive_failures=?
      WHERE task_id=?
    `).run(
      succeeded ? 'completed' : 'failed',
      new Date().toISOString(),
      failures,
      taskId,
    )
  })

  // Drain queue
  const next = queue.shift()
  if (next) spawnTask(db, next)
}

export function injectMessage(
  _db: Database,
  taskId: string,
  text: string,
): boolean {
  const entry = running.get(taskId)
  if (!entry) return false

  const sid = entry.sessionId ?? taskId
  const line = `${JSON.stringify({ type: 'human', text })}\n`

  appendFileSync(queueFile(sid), line)
  // Track injected offset so restarts don't replay
  const offset = existsSync(injectedFile(sid))
    ? parseInt(readFileSync(injectedFile(sid), 'utf8'), 10)
    : 0
  writeFileSync(injectedFile(sid), String(offset + Buffer.byteLength(line)))

  const stdin = entry.proc.stdin
  if (stdin && typeof stdin !== 'number') stdin.write(`${text}\n`)
  return true
}

export function emergencyStop(db: Database, taskId: string): void {
  const entry = running.get(taskId)
  if (!entry) return

  entry.proc.kill('SIGTERM')
  setTimeout(() => {
    try {
      entry.proc.kill('SIGKILL')
    } catch {
      /* already dead */
    }
  }, 3000)

  running.delete(taskId)
  try {
    unlinkSync(pidFile(taskId))
  } catch {
    /* ignore */
  }

  execWrite(db, () => {
    db.prepare(
      `UPDATE ops_tasks SET status='cancelled', ended_at=? WHERE task_id=?`,
    ).run(new Date().toISOString(), taskId)
  })
}

export function emergencyStopAll(db: Database): void {
  for (const taskId of [...running.keys()]) {
    emergencyStop(db, taskId)
  }
  queue.length = 0
}

export function runningCount(): number {
  return running.size
}
export function queueDepth(): number {
  return queue.length
}

export function runningTaskIds(): string[] {
  return [...running.keys()]
}
