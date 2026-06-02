import { useQueryClient } from '@tanstack/react-query'
import { Square, Trash2 } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Sheet } from '@/components/ui/Sheet'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { Textarea } from '@/components/ui/Textarea'
import { useTask, useTasks } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { relTime, shortCwd } from '@/lib/format'

/**
 * Local shape for a dispatcher task row as returned by the tasks API. Kept
 * inline here because the board only consumes these fields for display and
 * does not cross a validated server boundary that would warrant a core schema.
 */
interface Task {
  task_id: string
  title: string
  prompt: string
  cwd: string | null
  model: string | null
  status: string
  session_id: string | null
  consecutive_failures: number
  created_at: string
  started_at: string | null
  ended_at: string | null
  priority: string
  quadrant: string | null
  requires_approval: number
  risk_level: string
  dry_run: number
  execution_mode: string
  assigned_skill: string | null
  approved_at: string | null
  duration_ms: number | null
  output_summary: string | null
}

/** Per-status text-color tokens for the task board, so a task's lifecycle state reads as a consistent color across every lane and the detail sheet. */
// Maps each task status to the design-token text color used when rendering it,
// so status is legible at a glance without re-deriving the colour per call site.
const STATUS_COLORS: Record<string, string> = {
  pending: 'text-muted-foreground',
  running: 'text-primary',
  completed: 'text-status-green',
  failed: 'text-status-red',
  cancelled: 'text-muted-foreground',
}

/** The board's columns in lifecycle order; defining them here fixes the left-to-right layout (approval → done → failed) so a task visibly progresses across the board as its status changes. */
// The ordered status lanes (and their column headings) the board renders
// left-to-right, mirroring a task's lifecycle from approval through to failure.
const LANES: Array<{ status: string; label: string }> = [
  { status: 'awaiting_approval', label: 'Approval' },
  { status: 'pending', label: 'Pending' },
  { status: 'running', label: 'Running' },
  { status: 'completed', label: 'Done' },
  { status: 'failed', label: 'Failed' },
]

/**
 * Slide-over detail view for a single task: status, timing, prompt, recent
 * tool calls, and the action buttons (approve / rerun / cancel / delete) whose
 * availability depends on the task's current status.
 */
function TaskDetailDrawer({
  taskId,
  onClose,
}: {
  taskId: string
  onClose: () => void
}): React.ReactElement {
  const { data, isLoading } = useTask(taskId)
  const qc = useQueryClient()
  const task = data?.task as Task | undefined
  const tools = data?.tools as
    | Array<{
        tool_name: string
        timestamp: string
        duration_ms: number | null
        error: string | null
      }>
    | undefined

  async function cancel(): Promise<void> {
    await api.cancelTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  async function approve(): Promise<void> {
    await api.approveTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  async function rerun(): Promise<void> {
    await api.rerunTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  async function remove(): Promise<void> {
    await api.deleteTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }

  return (
    <Sheet open title={task?.title ?? 'Task'} onClose={onClose}>
      {isLoading || !task ? (
        <div className="h-32 animate-pulse rounded bg-muted" />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="kicker">Status</span>
              <p className={`mt-0.5 font-mono ${STATUS_COLORS[task.status]}`}>
                {task.status}
              </p>
            </div>
            <div>
              <span className="kicker">Started</span>
              <p className="mt-0.5 font-mono text-muted-foreground">
                {relTime(task.started_at)}
              </p>
            </div>
            {task.cwd && (
              <div className="col-span-2">
                <span className="kicker">CWD</span>
                <p className="mt-0.5 truncate font-mono text-muted-foreground">
                  {task.cwd}
                </p>
              </div>
            )}
            {task.consecutive_failures > 0 && (
              <div>
                <span className="kicker">Failures</span>
                <p className="mt-0.5 font-mono text-status-red">
                  {task.consecutive_failures}
                </p>
              </div>
            )}
          </div>

          <div>
            <p className="kicker mb-1">Prompt</p>
            <p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-muted-foreground text-xs">
              {task.prompt}
            </p>
          </div>

          {(tools?.length ?? 0) > 0 && (
            <div>
              <p className="kicker mb-2">Recent Tool Calls</p>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {tools?.map((tool) => (
                  <div
                    key={`${tool.tool_name}-${tool.timestamp}`}
                    className="flex items-center gap-2 border-border/40 border-b py-1 text-xs"
                  >
                    <span className="shrink-0 font-mono text-muted-foreground">
                      {new Date(tool.timestamp).toLocaleTimeString()}
                    </span>
                    <span
                      className={`font-mono ${tool.error ? 'text-status-red' : 'text-primary'}`}
                    >
                      {tool.tool_name}
                    </span>
                    {tool.duration_ms != null && (
                      <span className="ml-auto text-muted-foreground">
                        {tool.duration_ms}ms
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {task.status === 'awaiting_approval' && (
              <button
                type="button"
                onClick={approve}
                className="flex items-center gap-1.5 rounded-lg bg-status-yellow/10 px-3 py-1.5 font-mono text-status-yellow text-xs transition-colors hover:bg-status-yellow/20"
              >
                ✓ Approve
              </button>
            )}
            {task.status === 'failed' && (
              <button
                type="button"
                onClick={rerun}
                className="flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 font-mono text-primary text-xs transition-colors hover:bg-primary/20"
              >
                ↻ Rerun
              </button>
            )}
            {['pending', 'running', 'awaiting_approval'].includes(
              task.status,
            ) && (
              <button
                type="button"
                onClick={cancel}
                className="flex items-center gap-1.5 rounded-lg bg-status-red/10 px-3 py-1.5 font-mono text-status-red text-xs transition-colors hover:bg-status-red/20"
              >
                <Square size={12} /> Cancel
              </button>
            )}
            {['completed', 'failed', 'cancelled'].includes(task.status) && (
              <button
                type="button"
                onClick={remove}
                className="flex items-center gap-1.5 rounded-lg bg-muted px-3 py-1.5 font-mono text-muted-foreground text-xs transition-colors hover:bg-border"
              >
                <Trash2 size={12} /> Delete
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}

/**
 * Compact task summary shown inside a status lane: title, working directory,
 * relative start time, and a failure-count badge once a task has tripped the
 * consecutive-failure threshold. Clicking opens the detail drawer.
 */
function TaskCard({
  task,
  onClick,
}: {
  task: Task
  onClick: () => void
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-lg border border-border/50 bg-muted px-3 py-2.5 text-left transition-colors hover:bg-border"
    >
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 truncate text-foreground text-xs">
          {task.title}
        </span>
        {task.consecutive_failures >= 3 && (
          <Badge color="red">{task.consecutive_failures}×</Badge>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate font-mono text-muted-foreground text-xs">
          {shortCwd(task.cwd)}
        </span>
        <span className="text-muted-foreground text-xs">
          {relTime(task.started_at ?? task.created_at)}
        </span>
      </div>
    </button>
  )
}

/**
 * Slide-over form for queuing a new task: prompt, working directory, model,
 * priority, risk level, execution mode, and the approval / dry-run flags that
 * gate whether the dispatcher runs it immediately or holds it for review.
 */
function TaskComposerSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}): React.ReactElement {
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [cwd, setCwd] = useState('')
  const [model, setModel] = useState('')
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('medium')
  const [quadrant, setQuadrant] = useState('')
  const [riskLevel, setRiskLevel] = useState<'low' | 'medium' | 'high'>('low')
  const [executionMode, setExecutionMode] = useState<'stream' | 'classic'>(
    'stream',
  )
  const [requiresApproval, setRequiresApproval] = useState(false)
  const [dryRun, setDryRun] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (!prompt.trim()) {
      setError('Prompt is required')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api.createTask({
        title: title || prompt.slice(0, 60),
        prompt,
        cwd: cwd || undefined,
        model: model || undefined,
        priority,
        quadrant: quadrant || undefined,
        risk_level: riskLevel,
        execution_mode: executionMode,
        requires_approval: requiresApproval,
        dry_run: dryRun,
      })
      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task')
      setSaving(false)
    }
  }

  return (
    <Sheet open title="New Task" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="task-title" className="kicker mb-1 block">
            Title
          </label>
          <Input
            id="task-title"
            value={title}
            onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
              setTitle(e.target.value)
            }
            placeholder="Optional — defaults to first 60 chars of prompt"
          />
        </div>
        <div>
          <label htmlFor="task-prompt" className="kicker mb-1 block">
            Prompt *
          </label>
          <Textarea
            id="task-prompt"
            value={prompt}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>): void =>
              setPrompt(e.target.value)
            }
            rows={5}
            required
            placeholder="What should Claude do?"
            className="resize-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="task-cwd" className="kicker mb-1 block">
              CWD
            </label>
            <Input
              id="task-cwd"
              value={cwd}
              onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
                setCwd(e.target.value)
              }
              placeholder="~/Projects/..."
            />
          </div>
          <div>
            <label htmlFor="task-model" className="kicker mb-1 block">
              Model
            </label>
            <Select
              value={model || '__default__'}
              onValueChange={(nextValue: string): void =>
                setModel(nextValue === '__default__' ? '' : nextValue)
              }
            >
              <SelectTrigger id="task-model">
                <SelectValue placeholder="Default" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">Default</SelectItem>
                <SelectItem value="claude-opus-4-7">claude-opus-4-7</SelectItem>
                <SelectItem value="claude-sonnet-4-6">
                  claude-sonnet-4-6
                </SelectItem>
                <SelectItem value="claude-haiku-4-5-20251001">
                  claude-haiku-4-5
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="task-priority" className="kicker mb-1 block">
              Priority
            </label>
            <Select
              value={priority}
              onValueChange={(nextValue: string): void =>
                setPriority(nextValue as 'high' | 'medium' | 'low')
              }
            >
              <SelectTrigger id="task-priority">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="task-risk" className="kicker mb-1 block">
              Risk
            </label>
            <Select
              value={riskLevel}
              onValueChange={(nextValue: string): void =>
                setRiskLevel(nextValue as 'low' | 'medium' | 'high')
              }
            >
              <SelectTrigger id="task-risk">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="task-mode" className="kicker mb-1 block">
              Mode
            </label>
            <Select
              value={executionMode}
              onValueChange={(nextValue: string): void =>
                setExecutionMode(nextValue as 'stream' | 'classic')
              }
            >
              <SelectTrigger id="task-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="stream">Stream</SelectItem>
                <SelectItem value="classic">Classic</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <label htmlFor="task-quadrant" className="kicker mb-1 block">
            Quadrant
          </label>
          <Select
            value={quadrant || '__none__'}
            onValueChange={(nextValue: string): void =>
              setQuadrant(nextValue === '__none__' ? '' : nextValue)
            }
          >
            <SelectTrigger id="task-quadrant">
              <SelectValue placeholder="None" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">None</SelectItem>
              <SelectItem value="do">Do (urgent + important)</SelectItem>
              <SelectItem value="schedule">
                Schedule (not urgent + important)
              </SelectItem>
              <SelectItem value="delegate">
                Delegate (urgent + not important)
              </SelectItem>
              <SelectItem value="archive">
                Archive (not urgent + not important)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-6">
          <label className="flex cursor-pointer items-center gap-2 text-foreground text-sm">
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
                setRequiresApproval(e.target.checked)
              }
              className="rounded border-border bg-muted text-primary"
            />
            <span>Requires approval before running</span>
          </label>
          <label
            className="flex cursor-pointer items-center gap-2 text-foreground text-sm"
            title="Runs the task but skips any destructive actions"
          >
            <input
              type="checkbox"
              checked={dryRun}
              onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
                setDryRun(e.target.checked)
              }
              className="rounded border-border bg-muted text-primary"
            />
            <span>Dry run</span>
          </label>
        </div>
        {error && <p className="text-status-red text-xs">{error}</p>}
        <button
          type="submit"
          disabled={saving || !prompt.trim()}
          className="w-full rounded-lg bg-primary/20 py-2 font-mono text-primary text-sm transition-colors hover:bg-primary/30 disabled:opacity-40"
        >
          {(() => {
            if (saving) return 'Creating…'
            if (requiresApproval) return 'Create (needs approval)'
            return 'Create Task'
          })()}
        </button>
      </form>
    </Sheet>
  )
}

/**
 * Tasks-page kanban-style board showing tasks grouped by status
 * lane. Supports creating new tasks and viewing/acting on individual
 * tasks. Lifecycle stays inline because the loaded body owns local
 * `selected` + `composing` state plus the QueryClient invalidation
 * pattern. Chrome (title + new-task trigger) sits in
 * {@link MagpieCard}.
 */
export function TaskBoard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const { data, isLoading } = useTasks()
  const [selected, setSelected] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const qc = useQueryClient()
  const tasks = (data?.tasks ?? []) as Task[]

  const newTaskAction = (
    <button
      type="button"
      onClick={(): void => setComposing(true)}
      className="font-mono text-primary text-xs transition-colors hover:text-primary/80"
    >
      + New Task
    </button>
  )

  return (
    <>
      <MagpieCard
        id={id}
        title="Task Board"
        actions={newTaskAction}
        defaultColSpan={12}
        defaultRowSpan={2}
        {...gridProps}
      >
        {isLoading && <SkeletonCard />}
        {!isLoading && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {LANES.map(({ status, label }) => {
              const lane = tasks.filter((task) => task.status === status)
              return (
                <div key={status}>
                  <div className="mb-2 flex items-center gap-2">
                    <span className="font-mono text-muted-foreground text-xs">
                      {label}
                    </span>
                    {lane.length > 0 && (
                      <Badge color="neutral">{lane.length}</Badge>
                    )}
                  </div>
                  <div className="space-y-2">
                    {lane.map((task) => (
                      <TaskCard
                        key={task.task_id}
                        task={task}
                        onClick={(): void => setSelected(task.task_id)}
                      />
                    ))}
                    {lane.length === 0 && (
                      <p className="py-2 text-center text-muted-foreground/50 text-xs">
                        —
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </MagpieCard>
      {selected && (
        <TaskDetailDrawer
          taskId={selected}
          onClose={(): void => setSelected(null)}
        />
      )}
      {composing && (
        <TaskComposerSheet
          onClose={(): void => setComposing(false)}
          onCreated={(): void => {
            qc.invalidateQueries({ queryKey: ['tasks'] })
            setComposing(false)
          }}
        />
      )}
    </>
  )
}
