import { describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { Database } from 'bun:sqlite'

import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import {
  reconcilePendingTasks,
  reconcileRunningOrphans,
  RUNNING_ORPHAN_MARKER,
} from '../lib/dispatcher-reconcile'

/**
 * A Dispatcher fake that records enqueue calls and reports a fixed running set.
 * Reconciliation only touches `enqueue` and `runningTaskIds`, so the rest are
 * inert no-ops.
 */
function makeFakeDispatcher(runningIds: string[] = []): {
  dispatcher: Dispatcher
  enqueued: string[]
} {
  const enqueued: string[] = []
  const dispatcher: Dispatcher = {
    enqueue: (taskId: string) => {
      enqueued.push(taskId)
    },
    emergencyStop: () => {},
    emergencyStopAll: () => {},
    injectMessage: () => true,
    runningCount: () => runningIds.length,
    queueDepth: () => 0,
    runningTaskIds: () => [...runningIds],
  }
  return { dispatcher, enqueued }
}

function insertTask(
  db: Database,
  opts: {
    status: string
    createdAt: string
    consecutiveFailures?: number
  },
): string {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at, consecutive_failures)
     VALUES (?, 'test', 'p', ?, ?, ?)`,
  ).run(id, opts.status, opts.createdAt, opts.consecutiveFailures ?? 0)
  return id
}

function readTask(
  db: Database,
  taskId: string,
): {
  status: string
  ended_at: string | null
  output_summary: string | null
  consecutive_failures: number
} {
  const row = db
    .prepare(
      'SELECT status, ended_at, output_summary, consecutive_failures FROM ops_tasks WHERE task_id = ?',
    )
    .get(taskId) as {
    status: string
    ended_at: string | null
    output_summary: string | null
    consecutive_failures: number
  }
  return row
}

describe('reconcilePendingTasks', () => {
  test('enqueues every pending task in created_at ascending order', () => {
    const db = newMemoryDb()
    // Insert out of chronological order to prove the query sorts, not the
    // insertion sequence.
    const middle = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T10:00:00.000Z',
    })
    const oldest = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T08:00:00.000Z',
    })
    const newest = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T12:00:00.000Z',
    })

    const { dispatcher, enqueued } = makeFakeDispatcher()
    const count = reconcilePendingTasks({ db, dispatcher })

    expect(count).toBe(3)
    expect(enqueued).toEqual([oldest, middle, newest])
  })

  test('ignores tasks that are not pending', () => {
    const db = newMemoryDb()
    const pending = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T10:00:00.000Z',
    })
    insertTask(db, {
      status: 'awaiting_approval',
      createdAt: '2026-05-20T10:00:00.000Z',
    })
    insertTask(db, {
      status: 'running',
      createdAt: '2026-05-20T10:00:00.000Z',
    })
    insertTask(db, {
      status: 'completed',
      createdAt: '2026-05-20T10:00:00.000Z',
    })

    const { dispatcher, enqueued } = makeFakeDispatcher()
    const count = reconcilePendingTasks({ db, dispatcher })

    expect(count).toBe(1)
    expect(enqueued).toEqual([pending])
  })

  test('skips a pending task the dispatcher already considers running', () => {
    const db = newMemoryDb()
    const orphan = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T08:00:00.000Z',
    })
    const alreadyLive = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T09:00:00.000Z',
    })

    // Simulate a warm dispatcher that already has one of the pending rows
    // in-flight — only the genuine orphan should be re-enqueued.
    const { dispatcher, enqueued } = makeFakeDispatcher([alreadyLive])
    const count = reconcilePendingTasks({ db, dispatcher })

    expect(count).toBe(1)
    expect(enqueued).toEqual([orphan])
  })

  test('returns zero and enqueues nothing when there are no pending tasks', () => {
    const db = newMemoryDb()
    insertTask(db, {
      status: 'completed',
      createdAt: '2026-05-20T10:00:00.000Z',
    })

    const { dispatcher, enqueued } = makeFakeDispatcher()
    const count = reconcilePendingTasks({ db, dispatcher })

    expect(count).toBe(0)
    expect(enqueued).toEqual([])
  })
})

describe('reconcileRunningOrphans', () => {
  test('transitions every running row to failed with the marker', () => {
    const db = newMemoryDb()
    const a = insertTask(db, {
      status: 'running',
      createdAt: '2026-05-20T08:00:00.000Z',
    })
    const b = insertTask(db, {
      status: 'running',
      createdAt: '2026-05-20T09:00:00.000Z',
    })

    const count = reconcileRunningOrphans({ db })

    expect(count).toBe(2)
    for (const id of [a, b]) {
      const row = readTask(db, id)
      expect(row.status).toBe('failed')
      expect(row.output_summary).toBe(RUNNING_ORPHAN_MARKER)
      expect(row.ended_at).not.toBeNull()
    }
  })

  test('increments consecutive_failures by one', () => {
    const db = newMemoryDb()
    const id = insertTask(db, {
      status: 'running',
      createdAt: '2026-05-20T08:00:00.000Z',
      consecutiveFailures: 2,
    })

    reconcileRunningOrphans({ db })

    expect(readTask(db, id).consecutive_failures).toBe(3)
  })

  test('leaves non-running rows untouched', () => {
    const db = newMemoryDb()
    const pending = insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T08:00:00.000Z',
    })
    const completed = insertTask(db, {
      status: 'completed',
      createdAt: '2026-05-20T09:00:00.000Z',
    })
    const failed = insertTask(db, {
      status: 'failed',
      createdAt: '2026-05-20T10:00:00.000Z',
    })
    const cancelled = insertTask(db, {
      status: 'cancelled',
      createdAt: '2026-05-20T11:00:00.000Z',
    })

    const count = reconcileRunningOrphans({ db })

    expect(count).toBe(0)
    expect(readTask(db, pending).status).toBe('pending')
    expect(readTask(db, completed).status).toBe('completed')
    expect(readTask(db, failed).status).toBe('failed')
    expect(readTask(db, cancelled).status).toBe('cancelled')
    // Side fields must not have been touched on any of them.
    expect(readTask(db, pending).output_summary).toBeNull()
    expect(readTask(db, completed).output_summary).toBeNull()
  })

  test('returns zero when there are no running rows', () => {
    const db = newMemoryDb()
    insertTask(db, {
      status: 'pending',
      createdAt: '2026-05-20T10:00:00.000Z',
    })

    expect(reconcileRunningOrphans({ db })).toBe(0)
  })

  test('idempotent on second call — once-reconciled rows stay failed', () => {
    const db = newMemoryDb()
    const id = insertTask(db, {
      status: 'running',
      createdAt: '2026-05-20T08:00:00.000Z',
    })

    expect(reconcileRunningOrphans({ db })).toBe(1)
    const after1 = readTask(db, id)
    expect(reconcileRunningOrphans({ db })).toBe(0)
    const after2 = readTask(db, id)

    expect(after2.status).toBe('failed')
    expect(after2.consecutive_failures).toBe(after1.consecutive_failures)
    expect(after2.ended_at).toBe(after1.ended_at)
  })
})
