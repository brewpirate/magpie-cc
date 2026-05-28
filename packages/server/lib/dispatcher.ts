import { join } from 'node:path'
import {
  createLogger,
  errorMessage,
  nowIso,
  OpsTaskRowSchema,
} from '@helios/core'
import {
  appendFileSync,
  ensureDirSync,
  existsSync,
  fileSink,
  readFileSync,
  spawnSubprocess,
  type SpawnSubprocessOptions,
  type Subprocess,
  unlink,
  writeFile,
  writeFileSync,
} from '@helios/core/fs'
import { z } from 'zod'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'
import { config } from '../config'
import { processHeartbeatLine } from './heartbeat'

/** Module logger for the task dispatcher. */
const logger = createLogger('dispatcher')

/**
 * How long to wait after SIGTERM before escalating to SIGKILL on an
 * emergency-stopped task — gives the child a chance to flush and exit cleanly
 * before we force-kill it.
 */
const KILL_GRACE_PERIOD_MS = 3000

/**
 * Factory options for {@link createDispatcher}. All fields except `db` are
 * optional; tests override `spawnProcess`, `tmpDir`, and `maxConcurrent` to
 * avoid real subprocesses, filesystem collisions, and concurrency-cap timing.
 */
export interface CreateDispatcherOpts {
  db: SqliteAdapter
  /** Injectable for tests; defaults to the facade's `spawnSubprocess`. */
  spawnProcess?: (args: string[], opts?: SpawnSubprocessOptions) => Subprocess
  /** Override the `.tmp` root. Defaults to `join(process.cwd(), '.tmp')`. */
  tmpDir?: string
  /** Concurrency cap. Defaults to `config.maxConcurrent` (`CC_MAX_CONCURRENT` env, default 3). */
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

/**
 * Per-task bookkeeping held in the dispatcher's in-memory `running` map. Pairs
 * the live subprocess handle with the session id (resolved once the child
 * reports it) and the heartbeat fence depth so DECISION/INBOX parsing can
 * ignore lines inside fenced code blocks.
 */
interface RunningTask {
  proc: Subprocess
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
 * @param opts.spawnProcess - Replaces `spawnSubprocess` for tests; defaults to the facade
 * @param opts.tmpDir - Overrides the `.tmp` root for PID/log/queue files
 * @param opts.maxConcurrent - Concurrency cap; falls back to `CC_MAX_CONCURRENT` env or 3
 */
export function createDispatcher(opts: CreateDispatcherOpts): Dispatcher {
  const { db } = opts
  const spawnProcess = opts.spawnProcess ?? spawnSubprocess
  const tmpDir = opts.tmpDir ?? join(process.cwd(), '.tmp')
  const maxConcurrent = opts.maxConcurrent ?? config.maxConcurrent

  const pidsDir = join(tmpDir, 'pids')
  const logsDir = join(tmpDir, 'logs')
  const queueDir = join(tmpDir, 'queue')

  // One-time setup: ensure the three directories exist so that the
  // {@link fileSink} used as the stderr target has a parent at open time.
  for (const directory of [pidsDir, logsDir, queueDir]) ensureDirSync(directory)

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

  const setTaskRunning = defineWrite({
    db,
    params: z.object({
      started_at: z.iso.datetime(),
      task_id: z.string(),
    }),
    sql: "UPDATE ops_tasks SET status='running', started_at=$started_at WHERE task_id=$task_id",
  })

  const setTaskSessionId = defineWrite({
    db,
    params: z.object({
      session_id: z.string(),
      task_id: z.string(),
    }),
    sql: 'UPDATE ops_tasks SET session_id=$session_id WHERE task_id=$task_id',
  })

  const setTaskExitStatus = defineWrite({
    db,
    params: z.object({
      status: z.string(),
      ended_at: z.iso.datetime(),
      consecutive_failures: z.number().int(),
      task_id: z.string(),
    }),
    sql: `UPDATE ops_tasks
          SET status=$status, ended_at=$ended_at, consecutive_failures=$consecutive_failures
          WHERE task_id=$task_id`,
  })

  const setTaskCancelled = defineWrite({
    db,
    params: z.object({
      ended_at: z.iso.datetime(),
      task_id: z.string(),
    }),
    sql: "UPDATE ops_tasks SET status='cancelled', ended_at=$ended_at WHERE task_id=$task_id",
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
      stderr: fileSink(logFile(taskId)),
    })

    writeFile(pidFile(taskId), String(proc.pid)).catch(() => {})

    const entry: RunningTask = { proc, sessionId: null, fenceDepth: 0 }
    running.set(taskId, entry)

    logger.info({ taskId, pid: proc.pid }, 'task spawned')

    setTaskRunning.runInTransaction({ started_at: nowIso(), task_id: taskId })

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
            error: errorMessage(error),
          },
          'stdout reader failed',
        )
      }
    })().catch((_e) => {
      /* IIFE's try/catch already handles; this satisfies noFloatingPromises */
    })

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
            error: errorMessage(error),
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
        setTaskSessionId.runInTransaction({
          session_id: event.session_id as string,
          task_id: taskId,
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

    unlink(pidFile(taskId)).catch(() => {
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
      setTaskExitStatus.run({
        status: succeeded ? 'completed' : 'failed',
        ended_at: nowIso(),
        consecutive_failures: failures,
        task_id: taskId,
      })
    })

    const next = queue.shift()
    if (next) spawnTask(next)
  }

  function enqueue(taskId: string): void {
    // Idempotent: skip any task already running or queued so concurrent
    // callers and startup recovery can never admit — and double-execute —
    // the same task twice.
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

    // appendFileSync is the *sync* facade op on purpose — it's a single
    // O_APPEND syscall, atomic across concurrent callers. The async form
    // loses that property (see the facade's atomicity note); the
    // Bun-native Bun.file().exists()/text()/write sequence has the same
    // TOCTOU problem.
    appendFileSync(queueFile(sessionId), line)

    const offsetPath = injectedFile(sessionId)
    const previousOffset = existsSync(offsetPath)
      ? parseInt(readFileSync(offsetPath), 10)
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
    unlink(pidFile(taskId)).catch(() => {
      /* ignore */
    })

    setTaskCancelled.runInTransaction({ ended_at: nowIso(), task_id: taskId })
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
