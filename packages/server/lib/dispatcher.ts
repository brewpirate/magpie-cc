import type { Database } from 'bun:sqlite'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { createLogger, OpsTaskRowSchema } from '@helios/core'
import { z } from 'zod'
import { defineQuery, execWrite } from 'zqlite'
import { processHeartbeatLine } from './heartbeat'

const logger = createLogger('dispatcher')

const KILL_GRACE_PERIOD_MS = 3000

/**
 * Factory options for {@link createDispatcher}. All fields except `db` are
 * optional; tests override `spawnProcess`, `tmpDir`, and `maxConcurrent` to
 * avoid real subprocesses, filesystem collisions, and concurrency-cap timing.
 */
export interface CreateDispatcherOpts {
  db: Database
  /** Injectable for tests; defaults to global `Bun.spawn`. */
  spawnProcess?: typeof Bun.spawn
  /** Override the `.tmp` root. Defaults to `join(process.cwd(), '.tmp')`. */
  tmpDir?: string
  /** Concurrency cap. Defaults to `parseInt(process.env.CC_MAX_CONCURRENT ?? '3', 10)`. */
  maxConcurrent?: number
}

/**
 * Behaviour contract for an in-process task dispatcher. State (running map and
 * pending queue) lives on the instance, so multiple dispatchers can coexist
 * without sharing module-level state.
 */
export interface Dispatcher {
  enqueue(taskId: string): void
  emergencyStop(taskId: string): void
  emergencyStopAll(): void
  injectMessage(taskId: string, text: string): boolean
  runningCount(): number
  queueDepth(): number
  runningTaskIds(): string[]
}

interface RunningTask {
  proc: ReturnType<typeof Bun.spawn>
  sessionId: string | null
  fenceDepth: number // tracks ``` nesting for heartbeat fence-awareness
}

/**
 * Construct a dispatcher instance. All mutable state (the running map and
 * pending queue) is captured in the returned closure, so the function is safe
 * to call multiple times in the same process — useful for tests that want a
 * fixture instance alongside a real one.
 *
 * @param opts.db - SQLite connection used for status updates and lookups
 * @param opts.spawnProcess - Replaces `Bun.spawn` for tests; defaults to the global
 * @param opts.tmpDir - Overrides the `.tmp` root for PID/log/queue files
 * @param opts.maxConcurrent - Concurrency cap; falls back to `CC_MAX_CONCURRENT` env or 3
 */
export function createDispatcher(opts: CreateDispatcherOpts): Dispatcher {
  const { db } = opts
  const spawnProcess = opts.spawnProcess ?? Bun.spawn
  const tmpDir = opts.tmpDir ?? join(process.cwd(), '.tmp')
  const maxConcurrent =
    opts.maxConcurrent ?? parseInt(process.env.CC_MAX_CONCURRENT ?? '3', 10)

  const pidsDir = join(tmpDir, 'pids')
  const logsDir = join(tmpDir, 'logs')
  const queueDir = join(tmpDir, 'queue')

  // One-time setup: ensure the three directories exist so that Bun.file(...)
  // used as Bun.spawn's stderr target has a parent at open time. Bun has no
  // native mkdir, so node:fs is acceptable here per bun-native-apis.md.
  for (const dir of [pidsDir, logsDir, queueDir])
    mkdirSync(dir, { recursive: true })

  const running = new Map<string, RunningTask>() // taskId → RunningTask
  const queue: string[] = [] // pending taskIds waiting for a slot

  const findTaskById = defineQuery({
    db,
    params: z.object({ task_id: z.string() }),
    result: OpsTaskRowSchema,
    sql: 'SELECT * FROM ops_tasks WHERE task_id = $task_id',
  })

  const findTaskFailureCount = defineQuery({
    db,
    params: z.object({ task_id: z.string() }),
    result: z.object({ consecutive_failures: z.number().int() }),
    sql: 'SELECT consecutive_failures FROM ops_tasks WHERE task_id = $task_id',
  })

  const pidFile = (taskId: string): string => join(pidsDir, `${taskId}.pid`)
  const logFile = (taskId: string): string =>
    join(logsDir, `${taskId}.stderr.log`)
  const queueFile = (sessionId: string): string =>
    join(queueDir, `${sessionId}.jsonl`)
  const injectedFile = (sessionId: string): string =>
    join(queueDir, `${sessionId}.injected`)

  function spawnTask(taskId: string): void {
    const task = findTaskById.one({ task_id: taskId })
    if (!task) return

    const args = ['claude', '--dangerously-skip-permissions', '-p', task.prompt]
    if (task.model) args.push('--model', task.model)

    const proc = spawnProcess(args, {
      cwd: task.cwd ?? process.cwd(),
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: Bun.file(logFile(taskId)),
    })

    Bun.write(pidFile(taskId), String(proc.pid)).catch(() => {})

    const entry: RunningTask = { proc, sessionId: null, fenceDepth: 0 }
    running.set(taskId, entry)

    logger.info({ taskId, pid: proc.pid }, 'task spawned')

    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_tasks SET status='running', started_at=? WHERE task_id=?`,
      ).run(new Date().toISOString(), taskId)
    })

    // Stdout reader — extracts session_id and feeds heartbeat parsing.
    // Wrapped in a try/catch because processStdoutLine can throw (e.g.
    // TransactionRollbackError from execWrite) and an unhandled rejection
    // here would crash the dispatcher's per-task pump silently.
    ;(async () => {
      try {
        const decoder = new TextDecoder()
        let buf = ''
        for await (const chunk of proc.stdout as AsyncIterable<Uint8Array>) {
          buf += decoder.decode(chunk, { stream: true })
          const lines = buf.split('\n')
          buf = lines.pop() ?? ''
          for (const line of lines) {
            processStdoutLine(taskId, entry, line)
          }
        }
        if (buf) processStdoutLine(taskId, entry, buf)
      } catch (error) {
        logger.error(
          {
            taskId,
            error: error instanceof Error ? error.message : String(error),
          },
          'stdout reader failed',
        )
      }
    })()

    // Wait for exit — onTaskExit drains the queue. Catch errors so a failing
    // execWrite inside onTaskExit doesn't surface as an unhandled rejection.
    proc.exited
      .then((code) => {
        onTaskExit(taskId, code)
      })
      .catch((error) => {
        logger.error(
          {
            taskId,
            error: error instanceof Error ? error.message : String(error),
          },
          'task exit handler failed',
        )
      })
  }

  function processStdoutLine(
    taskId: string,
    entry: RunningTask,
    line: string,
  ): void {
    if (line.trimStart().startsWith('```')) {
      entry.fenceDepth += entry.fenceDepth > 0 ? -1 : 1
    }

    if (!entry.sessionId) {
      let event: { session_id?: string } | null = null
      try {
        event = JSON.parse(line) as { session_id?: string }
      } catch {
        /* non-JSON line — Claude Code emits prose stdout interleaved with JSONL events */
      }
      if (event?.session_id) {
        entry.sessionId = event.session_id
        logger.debug(
          { taskId, sessionId: event.session_id },
          'session id captured',
        )
        execWrite(db, () => {
          db.prepare(`UPDATE ops_tasks SET session_id=? WHERE task_id=?`).run(
            event.session_id as string,
            taskId,
          )
        })
      }
    }

    if (entry.fenceDepth === 0 && entry.sessionId) {
      processHeartbeatLine(db, entry.sessionId, line)
    }
  }

  function onTaskExit(taskId: string, code: number | null): void {
    // If the task is no longer in `running`, emergencyStop already removed it
    // and wrote status='cancelled' — skip the status update so we don't
    // overwrite 'cancelled' with 'failed' when the SIGTERM'd process exits.
    const wasRunning = running.delete(taskId)
    if (!wasRunning) {
      const next = queue.shift()
      if (next) spawnTask(next)
      return
    }

    Bun.file(pidFile(taskId))
      .delete()
      .catch(() => {
        /* already gone */
      })

    const succeeded = code === 0
    if (succeeded) {
      logger.info({ taskId, exitCode: code }, 'task completed')
    } else {
      logger.warn({ taskId, exitCode: code }, 'task failed')
    }
    execWrite(db, () => {
      const current = findTaskFailureCount.one({ task_id: taskId })
      const failures = succeeded ? 0 : (current?.consecutive_failures ?? 0) + 1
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

    const next = queue.shift()
    if (next) spawnTask(next)
  }

  function enqueue(taskId: string): void {
    // Idempotent: a task already running or queued must not be admitted twice.
    // This is the single point that enforces no-double-execution for every
    // caller (approve, create, rerun, manual trigger, and startup reconcile),
    // closing the double-enqueue window described in issue #50.
    if (running.has(taskId) || queue.includes(taskId)) return

    if (running.size < maxConcurrent) {
      spawnTask(taskId)
    } else {
      queue.push(taskId)
    }
  }

  function injectMessage(taskId: string, text: string): boolean {
    const entry = running.get(taskId)
    if (!entry) return false

    const sessionId = entry.sessionId ?? taskId
    const line = `${JSON.stringify({ type: 'human', text })}\n`

    // Use sync node:fs ops here — `appendFileSync` is a single atomic syscall.
    // The Bun-native `Bun.file().exists() / .text() / Bun.write` sequence has
    // a TOCTOU window that loses one append under concurrent calls.
    appendFileSync(queueFile(sessionId), line)

    const offsetPath = injectedFile(sessionId)
    const previousOffset = existsSync(offsetPath)
      ? parseInt(readFileSync(offsetPath, 'utf8'), 10)
      : 0
    writeFileSync(offsetPath, String(previousOffset + Buffer.byteLength(line)))

    const stdin = entry.proc.stdin
    if (stdin && typeof stdin !== 'number') stdin.write(`${text}\n`)
    return true
  }

  function emergencyStop(taskId: string): void {
    const entry = running.get(taskId)
    if (!entry) return

    logger.warn({ taskId }, 'emergency stop requested')
    entry.proc.kill('SIGTERM')
    setTimeout(() => {
      try {
        entry.proc.kill('SIGKILL')
      } catch {
        /* already dead */
      }
    }, KILL_GRACE_PERIOD_MS)

    running.delete(taskId)
    Bun.file(pidFile(taskId))
      .delete()
      .catch(() => {
        /* ignore */
      })

    execWrite(db, () => {
      db.prepare(
        `UPDATE ops_tasks SET status='cancelled', ended_at=? WHERE task_id=?`,
      ).run(new Date().toISOString(), taskId)
    })
  }

  function emergencyStopAll(): void {
    for (const taskId of [...running.keys()]) {
      emergencyStop(taskId)
    }
    queue.length = 0
  }

  return {
    enqueue,
    injectMessage,
    emergencyStop,
    emergencyStopAll,
    runningCount: () => running.size,
    queueDepth: () => queue.length,
    runningTaskIds: () => [...running.keys()],
  }
}
