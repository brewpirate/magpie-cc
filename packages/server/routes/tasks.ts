import {
  CreateTaskBody,
  ErrorSchema,
  errorMessage,
  nowIso,
  OkSchema,
  randomUUIDv7,
  TaskSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import { CountRowSchema } from '../lib/queries/common'
import { createFindTaskStatus } from '../lib/queries/tasks'

const ToolTimelineRowSchema = z.object({
  tool_use_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  timestamp: z.iso.datetime().nullable(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})

/** Path-param shape for the `{id}` routes — the task's UUID. */
const TaskIdParam = z.object({ id: z.string() })
/**
 * Query shape for the list endpoint: optional status filter plus
 * limit/offset pagination (defaults: 50 per page, capped at 200).
 */
const TaskListQuery = z.object({
  status: z.string().optional(),
  limit: z.coerce.number().min(1).max(200).optional().default(50),
  offset: z.coerce.number().min(0).optional().default(0),
})

/**
 * GET /tasks — paginated task list for Mission Control, optionally filtered
 * by status. Returns the matching rows plus a total count for the paginator.
 */
const getTasks = createRoute({
  method: 'get',
  path: '/',
  tags: ['Tasks'],
  summary: 'List tasks',
  request: { query: TaskListQuery },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ total: z.number(), tasks: z.array(TaskSchema) }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * POST /tasks — creates a task row and (unless it requires approval) enqueues
 * it on the dispatcher for execution. Returns the created task as read back
 * from the DB so the caller sees the canonical row.
 */
const createTask = createRoute({
  method: 'post',
  path: '/',
  tags: ['Tasks'],
  summary: 'Create and enqueue a task',
  request: {
    body: {
      content: { 'application/json': { schema: CreateTaskBody } },
      required: true,
    },
  },
  responses: {
    201: {
      content: { 'application/json': { schema: TaskSchema } },
      description: 'Created',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Validation error',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * GET /tasks/{id} — returns a single task plus its recent tool-call timeline
 * (drawn from the task's session), powering the task-detail drawer in
 * Mission Control.
 */
const getTask = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Tasks'],
  summary: 'Task detail with tool timeline',
  request: { params: TaskIdParam },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            task: TaskSchema,
            tools: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * PATCH /tasks/{id}/cancel — cancels a pending or running task. A running
 * task is emergency-stopped via the dispatcher; a pending one is marked
 * cancelled in place. Returns 400 for tasks already in a terminal state.
 */
const cancelTask = createRoute({
  method: 'patch',
  path: '/{id}/cancel',
  tags: ['Tasks'],
  summary: 'Cancel a pending or running task',
  request: { params: TaskIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Cannot cancel',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * POST /tasks/{id}/approve — releases a task that was held in
 * `awaiting_approval` (created with requires_approval) into the dispatcher
 * queue. Returns 400 if the task is not currently awaiting approval.
 */
const approveTask = createRoute({
  method: 'post',
  path: '/{id}/approve',
  tags: ['Tasks'],
  summary: 'Approve an awaiting_approval task',
  request: { params: TaskIdParam },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ approved: z.boolean() }) },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not awaiting approval',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * POST /tasks/{id}/rerun — resets a failed task back to pending and
 * re-enqueues it on the dispatcher. Only failed tasks are eligible; other
 * states return 400.
 */
const rerunTask = createRoute({
  method: 'post',
  path: '/{id}/rerun',
  tags: ['Tasks'],
  summary: 'Re-run a failed task',
  request: { params: TaskIdParam },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ rerun: z.boolean(), task_id: z.string() }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Task is not in failed state',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * DELETE /tasks/{id} — removes a task that has reached a terminal state
 * (completed/failed/cancelled). Pending or running tasks must be cancelled
 * first; the handler returns 400 otherwise.
 */
const deleteTask = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Tasks'],
  summary: 'Delete a completed/failed/cancelled task',
  request: { params: TaskIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Must cancel first',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * HTTP route group for the Mission Control task queue — listing, creating,
 * canceling, and emergency-stopping running tasks. Backed by `ops_tasks`;
 * dispatcher injection drives spawn/stop side effects on writes.
 */
export function tasksRouter(
  db: SqliteAdapter,
  dispatcher: Dispatcher,
): OpenAPIHono {
  const app = new OpenAPIHono()

  const findTaskStatus = createFindTaskStatus(db)

  /**
   * Discriminated outcome of {@link requireTaskStatus}: either the resolved
   * task-status row, or the "no such task" case the handler turns into the
   * shared `{ error: 'not found' }` 404. Returns plain data (not a
   * `context.json` response) so each handler keeps its own typed 404 and the
   * per-route success / status-guard shapes hono/zod-openapi checks.
   */
  type TaskStatusLookup =
    | { found: true; task: NonNullable<ReturnType<typeof findTaskStatus.one>> }
    | { found: false }

  /**
   * Look up a task's status by its `:id` path param. Replaces the three-line
   * preamble copy-pasted into every status-mutating handler:
   * {@link findTaskStatus}`.one` + the `if (!task)` not-found guard. Each
   * handler still applies its own per-status guard (`cannot cancel`, `not
   * awaiting_approval`, …) after this resolves, because those messages and
   * status codes differ per route.
   *
   * @param taskId - The task id from `context.req.valid('param')`.
   */
  function requireTaskStatus(taskId: string): TaskStatusLookup {
    const task = findTaskStatus.one({ task_id: taskId })
    if (!task) return { found: false }
    return { found: true, task }
  }

  const findToolTimeline = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: ToolTimelineRowSchema,
    sql: 'SELECT tool_use_id, tool_name, timestamp, duration_ms, error FROM tool_calls WHERE session_id = $session_id ORDER BY timestamp DESC LIMIT 50',
  })

  const findTaskById = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: TaskSchema,
    sql: 'SELECT * FROM ops_tasks WHERE task_id = $id',
  })

  // Task list has two shapes per `status` filter (on/off). Per
  // database-access.md "Dynamic SQL": one defineQuery handle per shape.
  // Count + list queries split into 4 total handles.
  const PaginationParamsSchema = z.object({
    limit: z.number().int(),
    offset: z.number().int(),
  })

  const countTasksAll = defineQuery({
    db,
    params: z.object({}),
    result: CountRowSchema,
    sql: 'SELECT COUNT(*) AS count FROM ops_tasks',
  })

  const countTasksByStatus = defineQuery({
    db,
    params: z.object({ status: z.string() }),
    result: CountRowSchema,
    sql: 'SELECT COUNT(*) AS count FROM ops_tasks WHERE status = $status',
  })

  const listTasksAll = defineQuery({
    db,
    params: PaginationParamsSchema,
    result: TaskSchema,
    sql: 'SELECT * FROM ops_tasks ORDER BY created_at DESC LIMIT $limit OFFSET $offset',
  })

  const listTasksByStatus = defineQuery({
    db,
    params: PaginationParamsSchema.extend({ status: z.string() }),
    result: TaskSchema,
    sql: 'SELECT * FROM ops_tasks WHERE status = $status ORDER BY created_at DESC LIMIT $limit OFFSET $offset',
  })

  const InsertTaskParamsSchema = z.object({
    task_id: z.string(),
    title: z.string(),
    prompt: z.string(),
    cwd: z.string().nullable(),
    model: z.string().nullable(),
    status: z.string(),
    created_at: z.iso.datetime(),
    priority: z.string(),
    quadrant: z.string().nullable(),
    requires_approval: z.number(),
    risk_level: z.string(),
    dry_run: z.number(),
    execution_mode: z.string(),
    assigned_skill: z.string().nullable(),
  })

  const insertTask = defineWrite({
    db,
    params: InsertTaskParamsSchema,
    sql: `
      INSERT INTO ops_tasks
        (task_id, title, prompt, cwd, model, status, created_at,
         priority, quadrant, requires_approval, risk_level, dry_run, execution_mode, assigned_skill)
      VALUES
        ($task_id, $title, $prompt, $cwd, $model, $status, $created_at,
         $priority, $quadrant, $requires_approval, $risk_level, $dry_run, $execution_mode, $assigned_skill)
    `,
  })

  const cancelPendingTask = defineWrite({
    db,
    params: z.object({
      ended_at: z.iso.datetime(),
      task_id: z.string(),
    }),
    sql: "UPDATE ops_tasks SET status='cancelled', ended_at=$ended_at WHERE task_id=$task_id",
  })

  const approveAwaitingTask = defineWrite({
    db,
    params: z.object({
      approved_at: z.iso.datetime(),
      task_id: z.string(),
    }),
    sql: "UPDATE ops_tasks SET status='pending', approved_at=$approved_at WHERE task_id=$task_id",
  })

  const resetTaskForRerun = defineWrite({
    db,
    params: z.object({ task_id: z.string() }),
    sql: `UPDATE ops_tasks
          SET status='pending', started_at=NULL, ended_at=NULL,
              session_id=NULL, output_summary=NULL
          WHERE task_id=$task_id`,
  })

  const deleteTaskRow = defineWrite({
    db,
    params: z.object({ task_id: z.string() }),
    sql: 'DELETE FROM ops_tasks WHERE task_id=$task_id',
  })

  app.openapi(getTasks, (context) => {
    const { status, limit, offset } = context.req.valid('query')
    const total = status
      ? (countTasksByStatus.one({ status })?.count ?? 0)
      : (countTasksAll.one({})?.count ?? 0)
    let tasks: z.infer<typeof TaskSchema>[]
    try {
      tasks = status
        ? listTasksByStatus.all({ status, limit, offset })
        : listTasksAll.all({ limit, offset })
    } catch (err) {
      return context.json(
        {
          error: `ops_tasks row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ total, tasks }, 200)
  })

  app.openapi(createTask, (context) => {
    const {
      title,
      prompt,
      cwd,
      model,
      priority,
      quadrant,
      requires_approval,
      risk_level,
      dry_run,
      execution_mode,
      assigned_skill,
    } = context.req.valid('json')
    const taskId = randomUUIDv7()
    const needsApproval = requires_approval ?? false
    const initialStatus = needsApproval ? 'awaiting_approval' : 'pending'
    insertTask.runInTransaction({
      task_id: taskId,
      title,
      prompt,
      cwd: cwd ?? null,
      model: model ?? null,
      status: initialStatus,
      created_at: nowIso(),
      priority: priority ?? 'medium',
      quadrant: quadrant ?? null,
      requires_approval: needsApproval ? 1 : 0,
      risk_level: risk_level ?? 'low',
      dry_run: dry_run ? 1 : 0,
      execution_mode: execution_mode ?? 'stream',
      assigned_skill: assigned_skill ?? null,
    })
    if (!needsApproval) dispatcher.enqueue(taskId)
    let createdTask: z.infer<typeof TaskSchema>
    try {
      const row = findTaskById.one({ id: taskId })
      if (!row)
        return context.json({ error: 'failed to read back created task' }, 500)
      createdTask = row
    } catch (err) {
      return context.json(
        {
          error: `ops_tasks row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json(createdTask, 201)
  })

  app.openapi(getTask, (context) => {
    const { id } = context.req.valid('param')
    let task: z.infer<typeof TaskSchema> | null
    try {
      task = findTaskById.one({ id })
    } catch (err) {
      return context.json(
        {
          error: `ops_tasks row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    if (!task) return context.json({ error: 'not found' }, 404)
    const tools: Record<string, unknown>[] = task.session_id
      ? findToolTimeline.all({ session_id: task.session_id })
      : []
    return context.json({ task, tools }, 200)
  })

  app.openapi(cancelTask, (context) => {
    const { id } = context.req.valid('param')
    const lookup = requireTaskStatus(id)
    if (!lookup.found) return context.json({ error: 'not found' }, 404)
    const { task } = lookup
    if (!['pending', 'running'].includes(task.status))
      return context.json(
        { error: `cannot cancel task in status '${task.status}'` },
        400,
      )
    if (task.status === 'running') {
      dispatcher.emergencyStop(id)
    } else {
      cancelPendingTask.runInTransaction({ ended_at: nowIso(), task_id: id })
    }
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(approveTask, (context) => {
    const { id } = context.req.valid('param')
    const lookup = requireTaskStatus(id)
    if (!lookup.found) return context.json({ error: 'not found' }, 404)
    const { task } = lookup
    if (task.status !== 'awaiting_approval')
      return context.json(
        { error: `task is '${task.status}', not awaiting_approval` },
        400,
      )
    approveAwaitingTask.runInTransaction({ approved_at: nowIso(), task_id: id })
    dispatcher.enqueue(id)
    return context.json({ approved: true }, 200)
  })

  app.openapi(rerunTask, (context) => {
    const { id } = context.req.valid('param')
    const lookup = requireTaskStatus(id)
    if (!lookup.found) return context.json({ error: 'not found' }, 404)
    const { task } = lookup
    if (task.status !== 'failed')
      return context.json(
        { error: `task is '${task.status}' — only failed tasks can be re-run` },
        400,
      )
    resetTaskForRerun.runInTransaction({ task_id: id })
    dispatcher.enqueue(id)
    return context.json({ rerun: true, task_id: id }, 200)
  })

  app.openapi(deleteTask, (context) => {
    const { id } = context.req.valid('param')
    const lookup = requireTaskStatus(id)
    if (!lookup.found) return context.json({ error: 'not found' }, 404)
    const { task } = lookup
    if (['pending', 'running'].includes(task.status))
      return context.json({ error: 'cancel task before deleting' }, 400)
    deleteTaskRow.runInTransaction({ task_id: id })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
