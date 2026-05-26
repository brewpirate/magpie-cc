import type React from 'react'
import { useMemo } from 'react'
import { cn } from '@/components/ui/utils'
import type { SessionEvent } from '@/lib/api'

type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'unknown'

interface TaskRecord {
  taskId: string
  subject: string
  status: TaskStatus
  lastSeenMs: number
}

interface ToolUseBlock {
  type: 'tool_use'
  id?: string
  name?: string
  input?: Record<string, unknown>
}

interface ToolResultBlock {
  type: 'tool_result'
  tool_use_id?: string
  content?: unknown
}

function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

function isToolResultBlock(block: unknown): block is ToolResultBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_result'
  )
}

function asTaskStatus(value: unknown): TaskStatus {
  if (value === 'pending' || value === 'in_progress' || value === 'completed') {
    return value
  }
  return 'unknown'
}

/**
 * Pull the literal text out of a tool_result `content` block. `content` is
 * either a string or an array of `{type: 'text', text: string}` parts; we
 * concatenate the text parts and return the joined value. Anything else
 * (images, structured outputs) is ignored — none of those would carry the
 * `Task #N` token we're looking for anyway.
 */
function extractToolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    if (
      typeof part === 'object' &&
      part !== null &&
      (part as { type?: unknown }).type === 'text'
    ) {
      const text = (part as { text?: unknown }).text
      if (typeof text === 'string') parts.push(text)
    }
  }
  return parts.join('\n')
}

const TASK_ID_FROM_RESULT_PATTERN = /Task\s+#(\d+)\s+created/u

/**
 * Walk every event once to build:
 *   - `toolUseIdToTaskId`: a `tool_use.id` (the TaskCreate call's id) → real
 *     `Task #N` mapping, sourced from the matching tool_result. Required to
 *     resolve TaskUpdate orphans, which reference `Task #N` directly.
 *   - `tasks`: the canonical record per real task id.
 *
 * TaskUpdate calls without a matching TaskCreate are dropped silently —
 * they used to materialise as `(unknown task)` rows and double the count.
 * If a TaskUpdate's `taskId` doesn't resolve, the create either happened
 * before this session or its tool_use_id couldn't be linked; either way,
 * over-reporting is worse than missing one row.
 */
function extractTasks(events: readonly SessionEvent[]): TaskRecord[] {
  const toolUseIdToTaskId = new Map<string, string>()
  const pendingCreate = new Map<string, { subject: string; tsMs: number }>()
  const tasks = new Map<string, TaskRecord>()

  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    const tsMs =
      event.ts_ms ?? (event.timestamp ? new Date(event.timestamp).getTime() : 0)

    for (const block of content) {
      if (isToolUseBlock(block)) {
        const name = block.name
        const toolUseId = block.id
        const input = block.input ?? {}

        if (name === 'TaskCreate' && toolUseId != null) {
          const subject =
            typeof input.subject === 'string' ? input.subject : '(no subject)'
          pendingCreate.set(toolUseId, { subject, tsMs })
        } else if (name === 'TaskUpdate') {
          const taskId = typeof input.taskId === 'string' ? input.taskId : null
          if (taskId == null) continue
          const existing = tasks.get(taskId)
          if (!existing) continue
          const status = asTaskStatus(input.status)
          if (status !== 'unknown') existing.status = status
          if (typeof input.subject === 'string')
            existing.subject = input.subject
          if (tsMs > existing.lastSeenMs) existing.lastSeenMs = tsMs
        }
      } else if (isToolResultBlock(block)) {
        const toolUseId = block.tool_use_id
        if (toolUseId == null) continue
        const pending = pendingCreate.get(toolUseId)
        if (!pending) continue
        // The TaskCreate result is plain text like
        // "Task #21 created successfully: Build vertical timeline (...)".
        // Parse the id; if we can't, fall back to the tool_use_id so we
        // still surface the task — just unmergeable with future updates.
        const text = extractToolResultText(block.content)
        const match = TASK_ID_FROM_RESULT_PATTERN.exec(text)
        const taskId = match != null ? match[1] : toolUseId
        pendingCreate.delete(toolUseId)
        toolUseIdToTaskId.set(toolUseId, taskId)
        tasks.set(taskId, {
          taskId,
          subject: pending.subject,
          status: 'pending',
          lastSeenMs: pending.tsMs,
        })
      }
    }
  }

  // TaskCreate calls whose result never appeared (in-flight at session end,
  // or stripped during export). Surface them with the synthetic id so the
  // count still reflects what the agent asked for.
  for (const [toolUseId, { subject, tsMs }] of pendingCreate) {
    tasks.set(toolUseId, {
      taskId: toolUseId,
      subject,
      status: 'pending',
      lastSeenMs: tsMs,
    })
  }

  return [...tasks.values()].sort(
    (first, second) => second.lastSeenMs - first.lastSeenMs,
  )
}

/** Props for the per-session tasks card on `/sessions/$id` — shows TodoWrite/etc tasks the agent created during this session. */
export interface TasksCardProps {
  events: readonly SessionEvent[]
}

/**
 * Claude's in-session task list (TaskCreate / TaskUpdate calls). Useful as a
 * "what was the agent trying to do" summary independent of the conversation
 * text — at a glance you can see how many tasks the agent opened, how many
 * it finished, and whether anything stalled in `in_progress`.
 */
export function TasksCard({ events }: TasksCardProps): React.ReactElement {
  const tasks = useMemo(() => extractTasks(events), [events])

  const counts = useMemo(() => {
    const byStatus: Record<TaskStatus, number> = {
      pending: 0,
      in_progress: 0,
      completed: 0,
      unknown: 0,
    }
    for (const task of tasks) byStatus[task.status]++
    return byStatus
  }, [tasks])

  return (
    <div
      id="card-tasks"
      className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
    >
      <CardKicker>Tasks</CardKicker>

      {tasks.length === 0 ? (
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No TaskCreate or TaskUpdate calls in this session.
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-muted-foreground text-xs">
            <span>{tasks.length} total</span>
            {counts.completed > 0 && (
              <span className="text-status-green">{counts.completed} done</span>
            )}
            {counts.in_progress > 0 && (
              <span className="text-status-amber">
                {counts.in_progress} in progress
              </span>
            )}
            {counts.pending > 0 && <span>{counts.pending} pending</span>}
          </div>

          <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto font-mono text-xs">
            {tasks.map((task) => (
              <li
                key={task.taskId}
                className="flex items-start gap-2"
                title={task.subject}
              >
                <StatusDot status={task.status} />
                <span
                  className={cn(
                    'truncate',
                    task.status === 'completed'
                      ? 'text-muted-foreground/70 line-through'
                      : 'text-foreground',
                  )}
                >
                  {task.subject}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function StatusDot({ status }: { status: TaskStatus }): React.ReactElement {
  let className = 'mt-1 size-2 shrink-0 rounded-full border border-border'
  if (status === 'completed') className += ' bg-status-green'
  else if (status === 'in_progress')
    className += ' bg-status-amber animate-pulse'
  else if (status === 'pending') className += ' bg-muted-foreground/30'
  return <span aria-hidden className={className} />
}

function CardKicker({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}
