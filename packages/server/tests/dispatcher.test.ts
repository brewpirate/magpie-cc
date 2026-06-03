import { describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Database } from 'bun:sqlite'
import { z } from 'zod'

import { newMemoryDb } from '../db'
import { createDispatcher } from '../lib/dispatcher'

const TaskStatusRowSchema = z.object({ status: z.string() })

interface FakeProcRecord {
  pid: number
  exited: Promise<number>
  finish: (code: number) => void
  stdinWrites: string[]
  killed: string[]
}

interface FakeSpawn {
  spawn: typeof Bun.spawn
  calls: { args: string[]; opts: unknown }[]
  procs: FakeProcRecord[]
}

function makeFakeSpawn(): FakeSpawn {
  const calls: FakeSpawn['calls'] = []
  const procs: FakeProcRecord[] = []
  const emptyStream = (): AsyncIterable<Uint8Array> =>
    (async function* () {})()

  const fake = (args: string[], opts: unknown) => {
    let resolveExit: (code: number) => void = () => {}
    const exited = new Promise<number>((resolve) => {
      resolveExit = resolve
    })
    const stdinWrites: string[] = []
    const killed: string[] = []
    const record: FakeProcRecord = {
      pid: 10_000 + procs.length,
      exited,
      finish: (code) => resolveExit(code),
      stdinWrites,
      killed,
    }
    const proc = {
      pid: record.pid,
      stdin: { write: (chunk: string) => stdinWrites.push(chunk) },
      stdout: emptyStream(),
      stderr: emptyStream(),
      exited,
      kill: (signal?: string) => killed.push(signal ?? 'SIGTERM'),
    }
    calls.push({ args, opts })
    procs.push(record)
    return proc
  }

  return {
    spawn: fake as unknown as typeof Bun.spawn,
    calls,
    procs,
  }
}

function seedTask(db: Database, prompt = 'p'): string {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
     VALUES (?, 'test', ?, 'pending', ?)`,
  ).run(id, prompt, new Date().toISOString())
  return id
}

const tick = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

// Build the standard dispatcher test rig: a fresh in-memory db, a fake spawn,
// a throwaway tmp dir, and a dispatcher wired to all three. Replaces the
// `newMemoryDb() + makeFakeSpawn() + mkdtempSync(...) + createDispatcher({...})`
// block every dispatcher test opens with — the createDispatcher wiring is the
// shared knowledge, so a constructor-arg change lands in one place.
function makeDispatcherSetup(opts: { maxConcurrent?: number } = {}): {
  db: Database
  fake: FakeSpawn
  tmp: string
  dispatcher: ReturnType<typeof createDispatcher>
} {
  const db = newMemoryDb()
  const fake = makeFakeSpawn()
  const tmp = mkdtempSync(join(tmpdir(), 'disp-'))
  const dispatcher = createDispatcher({
    db,
    spawnProcess: fake.spawn,
    tmpDir: tmp,
    ...(opts.maxConcurrent === undefined ? {} : { maxConcurrent: opts.maxConcurrent }),
  })
  return { db, fake, tmp, dispatcher }
}

// Build a dispatcher rig, seed one task, enqueue it, let the microtask queue
// flush, and assert it is the single running task. Returns the rig plus the
// seeded task id. Replaces the setup + seedTask + enqueue + tick + `expect(
// runningCount).toBe(1)` preamble the emergencyStop / idempotent-running tests
// share before they diverge.
async function runSingleTask(): Promise<{
  db: Database
  fake: FakeSpawn
  dispatcher: ReturnType<typeof createDispatcher>
  taskId: string
}> {
  const { db, fake, dispatcher } = makeDispatcherSetup()
  const taskId = seedTask(db)
  dispatcher.enqueue(taskId)
  await tick()
  expect(dispatcher.runningCount()).toBe(1)
  return { db, fake, dispatcher, taskId }
}

describe('createDispatcher', () => {
  test('dispatch invokes injected spawner with claude args and marks task running', async () => {
    const { db, fake, dispatcher } = makeDispatcherSetup()

    const taskId = seedTask(db, 'hello world')
    dispatcher.enqueue(taskId)
    await tick()

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]!.args).toEqual([
      'claude',
      '--dangerously-skip-permissions',
      '-p',
      'hello world',
    ])

    const row = TaskStatusRowSchema.parse(
      db
        .prepare('SELECT status FROM ops_tasks WHERE task_id=?')
        .get(taskId),
    )
    expect(row.status).toBe('running')
    expect(dispatcher.runningCount()).toBe(1)
    expect(dispatcher.runningTaskIds()).toEqual([taskId])

    fake.procs[0]!.finish(0)
  })

  test('queue drains in FIFO order when concurrency cap is reached', async () => {
    const { db, fake, dispatcher } = makeDispatcherSetup({ maxConcurrent: 1 })

    const ids = [seedTask(db), seedTask(db), seedTask(db)]
    for (const id of ids) dispatcher.enqueue(id)
    await tick()

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]!.args[3]).toBe('p')
    expect(dispatcher.queueDepth()).toBe(2)

    fake.procs[0]!.finish(0)
    await tick()
    expect(fake.calls).toHaveLength(2)
    expect(dispatcher.queueDepth()).toBe(1)

    fake.procs[1]!.finish(0)
    await tick()
    expect(fake.calls).toHaveLength(3)
    expect(dispatcher.queueDepth()).toBe(0)

    fake.procs[2]!.finish(0)
    await tick()
    expect(dispatcher.runningCount()).toBe(0)

    for (const id of ids) {
      const row = TaskStatusRowSchema.parse(
        db.prepare('SELECT status FROM ops_tasks WHERE task_id=?').get(id),
      )
      expect(row.status).toBe('completed')
    }
  })

  test('two dispatcher instances share no state', async () => {
    const dbA = newMemoryDb()
    const dbB = newMemoryDb()
    const fakeA = makeFakeSpawn()
    const fakeB = makeFakeSpawn()
    const tmpA = mkdtempSync(join(tmpdir(), 'disp-A-'))
    const tmpB = mkdtempSync(join(tmpdir(), 'disp-B-'))
    const a = createDispatcher({
      db: dbA,
      spawnProcess: fakeA.spawn,
      tmpDir: tmpA,
      maxConcurrent: 5,
    })
    const b = createDispatcher({
      db: dbB,
      spawnProcess: fakeB.spawn,
      tmpDir: tmpB,
      maxConcurrent: 5,
    })

    a.enqueue(seedTask(dbA))
    a.enqueue(seedTask(dbA))
    await tick()

    expect(fakeA.calls).toHaveLength(2)
    expect(fakeB.calls).toHaveLength(0)
    expect(a.runningCount()).toBe(2)
    expect(b.runningCount()).toBe(0)

    b.enqueue(seedTask(dbB))
    await tick()

    expect(fakeA.calls).toHaveLength(2)
    expect(fakeB.calls).toHaveLength(1)
    expect(a.runningCount()).toBe(2)
    expect(b.runningCount()).toBe(1)

    fakeA.procs[0]!.finish(0)
    fakeA.procs[1]!.finish(0)
    fakeB.procs[0]!.finish(0)
    await tick()
  })

  test('injectMessage atomically appends to the queue file and writes to stdin', async () => {
    const { db, fake, tmp, dispatcher } = makeDispatcherSetup()

    const taskId = seedTask(db, 'do work')
    dispatcher.enqueue(taskId)
    await tick()

    const ok = dispatcher.injectMessage(taskId, 'first')
    expect(ok).toBe(true)
    expect(dispatcher.injectMessage(taskId, 'second')).toBe(true)

    // Two appends to the same session file — both lines must survive.
    const queuePath = join(tmp, 'queue', `${taskId}.jsonl`)
    const lines = readFileSync(queuePath, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2)
    expect(JSON.parse(lines[0]!)).toEqual({ type: 'human', text: 'first' })
    expect(JSON.parse(lines[1]!)).toEqual({ type: 'human', text: 'second' })

    // Offset file accumulates the byte counts of the appended lines.
    const offsetPath = join(tmp, 'queue', `${taskId}.injected`)
    const expectedOffset = lines.reduce((sum, line) => sum + line.length + 1, 0)
    expect(parseInt(readFileSync(offsetPath, 'utf8'), 10)).toBe(expectedOffset)

    expect(fake.procs[0]!.stdinWrites).toEqual(['first\n', 'second\n'])

    expect(dispatcher.injectMessage('not-a-running-task', 'x')).toBe(false)

    fake.procs[0]!.finish(0)
  })

  test('emergencyStop status is not overwritten by the killed process exit', async () => {
    const { db, fake, dispatcher, taskId } = await runSingleTask()

    dispatcher.emergencyStop(taskId)
    expect(dispatcher.runningCount()).toBe(0)
    const afterStop = TaskStatusRowSchema.parse(
      db.prepare('SELECT status FROM ops_tasks WHERE task_id=?').get(taskId),
    )
    expect(afterStop.status).toBe('cancelled')

    // The killed proc finally exits — onTaskExit runs, but must NOT clobber
    // the 'cancelled' status with 'failed'.
    fake.procs[0]!.finish(143) // 128 + SIGTERM
    await tick()

    const afterExit = TaskStatusRowSchema.parse(
      db.prepare('SELECT status FROM ops_tasks WHERE task_id=?').get(taskId),
    )
    expect(afterExit.status).toBe('cancelled')
  })

  test('enqueue is idempotent for a task already running', async () => {
    const { fake, dispatcher, taskId } = await runSingleTask()

    // Re-enqueue the same task — the dispatcher must not spawn it a second time.
    dispatcher.enqueue(taskId)
    await tick()
    expect(fake.calls).toHaveLength(1)
    expect(dispatcher.runningCount()).toBe(1)
    expect(dispatcher.queueDepth()).toBe(0)

    fake.procs[0]!.finish(0)
  })

  test('enqueue is idempotent for a task already queued', async () => {
    const { db, fake, dispatcher } = makeDispatcherSetup({ maxConcurrent: 1 })

    const running = seedTask(db)
    const queued = seedTask(db)
    dispatcher.enqueue(running)
    dispatcher.enqueue(queued)
    await tick()
    expect(dispatcher.runningCount()).toBe(1)
    expect(dispatcher.queueDepth()).toBe(1)

    // Second enqueue of the already-queued task must not grow the queue.
    dispatcher.enqueue(queued)
    expect(dispatcher.queueDepth()).toBe(1)

    fake.procs[0]!.finish(0)
    await tick()
    // The queued task drains exactly once — total spawns is 2, not 3.
    expect(fake.calls).toHaveLength(2)

    fake.procs[1]!.finish(0)
    await tick()
  })
})
