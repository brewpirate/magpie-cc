import { OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'

/**
 * HTTP route group for the operator-facing dispatcher controls:
 * manual task triggering plus the emergency-stop endpoints (per-task
 * and stop-all). Previously inlined in `index.ts`; extracted so the
 * dispatcher-control surface is discoverable alongside the rest of the
 * API in `routes/`. Receives the dispatcher as an injected parameter
 * (per `dependency-injection.md`).
 *
 * Note: there is a tiny `findTaskStatusForTrigger` defineQuery handle
 * here that mirrors `routes/tasks.ts`'s `findTaskStatus`. They cannot
 * share a handle because tasks.ts doesn't export its query handles —
 * extracting to `lib/queries/` is a separate cleanup tracked in the
 * server-restructure plan.
 */
export function dispatcherRouter(
  db: SqliteAdapter,
  dispatcher: Dispatcher,
): OpenAPIHono {
  const findTaskStatusForTrigger = defineQuery({
    db,
    params: z.object({ task_id: z.string() }),
    result: z.object({ status: z.string() }),
    sql: 'SELECT status FROM ops_tasks WHERE task_id = $task_id',
  })

  const app = new OpenAPIHono()

  app.post('/dispatcher/trigger', async (context) => {
    const body = (await context.req.json().catch(() => ({}))) as {
      task_id?: string
    }
    if (!body.task_id) return context.json({ error: 'task_id required' }, 400)
    const task = findTaskStatusForTrigger.one({ task_id: body.task_id })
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
