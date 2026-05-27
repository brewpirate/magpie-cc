import { OpenAPIHono } from '@hono/zod-openapi'
import type { SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import { createFindTaskStatus } from '../lib/queries/tasks'

/**
 * HTTP route group for the operator-facing dispatcher controls:
 * manual task triggering plus the emergency-stop endpoints (per-task
 * and stop-all). Previously inlined in `index.ts`; extracted so the
 * dispatcher-control surface is discoverable alongside the rest of the
 * API in `routes/`. Receives the dispatcher as an injected parameter
 * (per `dependency-injection.md`).
 *
 * The task-status lookup used by `/dispatcher/trigger` comes from the
 * shared `lib/queries/tasks` bundle — the same `findTaskStatus` handle
 * `routes/tasks.ts` uses, so the two no longer carry near-identical
 * inline copies of the same `SELECT status FROM ops_tasks` query.
 */
export function dispatcherRouter(
  db: SqliteAdapter,
  dispatcher: Dispatcher,
): OpenAPIHono {
  const findTaskStatus = createFindTaskStatus(db)

  const app = new OpenAPIHono()

  app.post('/dispatcher/trigger', async (context) => {
    const body = (await context.req.json().catch(() => ({}))) as {
      task_id?: string
    }
    if (!body.task_id) return context.json({ error: 'task_id required' }, 400)
    const task = findTaskStatus.one({ task_id: body.task_id })
    if (!task) return context.json({ error: 'not found' }, 404)
    if (task.status !== 'pending')
      return context.json(
        { error: `task is '${task.status}', not pending` },
        400,
      )
    dispatcher.enqueue(body.task_id)
    return context.json({ triggered: true })
  })

  app.post('/system/emergency-stop', async (context) => {
    const body = (await context.req.json().catch(() => ({}))) as {
      task_id?: string
    }
    if (body.task_id) {
      dispatcher.emergencyStop(body.task_id)
      return context.json({ ok: true, stopped: [body.task_id] })
    }
    dispatcher.emergencyStopAll()
    return context.json({ ok: true, stopped: 'all' })
  })

  app.get('/system/emergency-stop/status', (context) => {
    return context.json({
      running: dispatcher.runningCount(),
      queued: dispatcher.queueDepth(),
    })
  })

  return app
}
