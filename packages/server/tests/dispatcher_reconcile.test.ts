import { describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { Database } from 'bun:sqlite'

import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import { reconcilePendingTasks } from '../lib/dispatcher-reconcile'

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
  opts: { status: string; createdAt: string },
): string {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
     VALUES (?, 'test', 'p', ?, ?)`,
  ).run(id, opts.status, opts.createdAt)
  return id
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
