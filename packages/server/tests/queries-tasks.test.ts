import { describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { Database } from 'bun:sqlite'

import { newMemoryDb } from '../db'
import { createFindTaskStatus } from '../lib/queries/tasks'

/**
 * Insert one ops_tasks row with the given status and return its id. Uses raw
 * db.prepare per the database-access.md test allowlist — tests may bypass
 * zqlite to set up state.
 */
function seedTaskWithStatus(db: Database, status: string): string {
  const taskId = randomUUID()
  db.prepare(
    `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
     VALUES (?, 'test', 'p', ?, ?)`,
  ).run(taskId, status, new Date().toISOString())
  return taskId
}

describe('createFindTaskStatus', () => {
  test('returns the stored status for an existing task', () => {
    const db = newMemoryDb()
    const taskId = seedTaskWithStatus(db, 'pending')

    const findTaskStatus = createFindTaskStatus(db)
    const row = findTaskStatus.one({ task_id: taskId })

    expect(row).not.toBeNull()
    expect(row?.status).toBe('pending')
  })

  test('returns the actual status, not a default, for a non-pending task', () => {
    const db = newMemoryDb()
    const taskId = seedTaskWithStatus(db, 'awaiting_approval')

    const findTaskStatus = createFindTaskStatus(db)
    const row = findTaskStatus.one({ task_id: taskId })

    expect(row?.status).toBe('awaiting_approval')
  })

  test('returns null when no task matches the id', () => {
    const db = newMemoryDb()
    const findTaskStatus = createFindTaskStatus(db)

    const row = findTaskStatus.one({ task_id: 'does-not-exist' })

    expect(row).toBeNull()
  })
})
