import {
  CreateTaskBody,
  ErrorSchema,
  errorMessage,
  nowIso,
  OkSchema,
  randomUUIDv7,
  TaskSchema,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import { CountRowSchema } from '../lib/queries/common'

const TaskStatusRowSchema = z.object({ status: z.string() })

const ToolTimelineRowSchema = z.object({
  tool_use_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  ts: z.string().nullable(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})

const TaskIdParam = z.object({ id: z.string() })
const TaskListQuery = z.object({
  status: z.string().optional(),
  limit: z.coerce.number().min(1).max(200).optional().default(50),
  offset: z.coerce.number().min(0).optional().default(0),
})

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

  const findTaskStatus = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: TaskStatusRowSchema,
    sql: 'SELECT status FROM ops_tasks WHERE task_id = $id',
  })

  const findToolTimeline = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: ToolTimelineRowSchema,
    sql: 'SELECT tool_use_id, tool_name, ts, duration_ms, error FROM tool_calls WHERE session_id = $session_id ORDER BY ts DESC LIMIT 50',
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
    sql: 'SELECT COUNT(*) AS n FROM ops_tasks',
  })

  const countTasksByStatus = defineQuery({
    db,
    params: z.object({ status: z.string() }),
    result: CountRowSchema,
    sql: 'SELECT COUNT(*) AS n FROM ops_tasks WHERE status = $status',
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

  const insertTask = defineQuery({
    db,
    params: InsertTaskParamsSchema,
    result: z.object({}),
    sql: `
      INSERT INTO ops_tasks
        (task_id, title, prompt, cwd, model, status, created_at,
         priority, quadrant, requires_approval, risk_level, dry_run, execution_mode, assigned_skill)
      VALUES
        ($task_id, $title, $prompt, $cwd, $model, $status, $created_at,
         $priority, $quadrant, $requires_approval, $risk_level, $dry_run, $execution_mode, $assigned_skill)
    `,
  })

  const cancelPendingTask = defineQuery({
    db,
    params: z.object({
      ended_at: z.iso.datetime(),
      task_id: z.string(),
    }),
    result: z.object({}),
    sql: "UPDATE ops_tasks SET status='cancelled', ended_at=$ended_at WHERE task_id=$task_id",
  })

  const approveAwaitingTask = defineQuery({
    db,
    params: z.object({
      approved_at: z.iso.datetime(),
      task_id: z.string(),
    }),
    result: z.object({}),
    sql: "UPDATE ops_tasks SET status='pending', approved_at=$approved_at WHERE task_id=$task_id",
  })

  const resetTaskForRerun = defineQuery({
    db,
    params: z.object({ task_id: z.string() }),
    result: z.object({}),
    sql: `UPDATE ops_tasks
          SET status='pending', started_at=NULL, ended_at=NULL,
              session_id=NULL, output_summary=NULL
          WHERE task_id=$task_id`,
  })

  const deleteTaskRow = defineQuery({
    db,
    params: z.object({ task_id: z.string() }),
    result: z.object({}),
    sql: 'DELETE FROM ops_tasks WHERE task_id=$task_id',
  })

  app.openapi(getTasks, (context) => {
    const { status, limit, offset } = context.req.valid('query')
    const total = status
      ? (countTasksByStatus.one({ status })?.n ?? 0)
      : (countTasksAll.one({})?.n ?? 0)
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
    execWrite(db, () => {
      insertTask.run({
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
    const task = findTaskStatus.one({ id })
    if (!task) return context.json({ error: 'not found' }, 404)
    if (!['pending', 'running'].includes(task.status))
      return context.json(
        { error: `cannot cancel task in status '${task.status}'` },
        400,
      )
    if (task.status === 'running') {
      dispatcher.emergencyStop(id)
    } else {
      execWrite(db, () => {
        cancelPendingTask.run({ ended_at: nowIso(), task_id: id })
      })
    }
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(approveTask, (context) => {
    const { id } = context.req.valid('param')
    const task = findTaskStatus.one({ id })
    if (!task) return context.json({ error: 'not found' }, 404)
    if (task.status !== 'awaiting_approval')
      return context.json(
        { error: `task is '${task.status}', not awaiting_approval` },
        400,
      )
    execWrite(db, () => {
      approveAwaitingTask.run({ approved_at: nowIso(), task_id: id })
    })
    dispatcher.enqueue(id)
    return context.json({ approved: true }, 200)
  })

  app.openapi(rerunTask, (context) => {
    const { id } = context.req.valid('param')
    const task = findTaskStatus.one({ id })
    if (!task) return context.json({ error: 'not found' }, 404)
    if (task.status !== 'failed')
      return context.json(
        { error: `task is '${task.status}' — only failed tasks can be re-run` },
        400,
      )
    execWrite(db, () => {
      resetTaskForRerun.run({ task_id: id })
    })
    dispatcher.enqueue(id)
    return context.json({ rerun: true, task_id: id }, 200)
  })

  app.openapi(deleteTask, (context) => {
    const { id } = context.req.valid('param')
    const task = findTaskStatus.one({ id })
    if (!task) return context.json({ error: 'not found' }, 404)
    if (['pending', 'running'].includes(task.status))
      return context.json({ error: 'cancel task before deleting' }, 400)
    execWrite(db, () => {
      deleteTaskRow.run({ task_id: id })
    })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
