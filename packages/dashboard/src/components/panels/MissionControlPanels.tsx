import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Square,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Sheet } from '@/components/ui/Sheet'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import {
  useDecisionLatency,
  useDecisions,
  useEmergencyStatus,
  useInbox,
  useSchedules,
  useTask,
  useTasks,
} from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { nextFireAt } from '@helios/core'

// ─── Types ─────────────────────────────────────────────────────────────────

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
interface Schedule {
  schedule_id: string
  title: string
  cron: string
  prompt: string
  enabled: number
  next_fire_at: string | null
  last_fire_at: string | null
  created_at: string
}
interface Decision {
  decision_id: string
  session_id: string
  prompt: string
  status: string
  created_at: string
  session_title: string | null
}
interface InboxMessage {
  message_id: string
  session_id: string
  body: string
  read: number
  created_at: string
  session_title: string | null
}

function relTime(ts: string | null) {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return `${Math.floor(d / 86_400_000)}d ago`
}

const STATUS_COLORS: Record<string, string> = {
  pending: 'text-text-subtle',
  running: 'text-accent',
  completed: 'text-status-green',
  failed: 'text-status-red',
  cancelled: 'text-text-subtle',
}

// ─── Emergency Stop Banner ─────────────────────────────────────────────────

export function EmergencyStopBanner() {
  const { data } = useEmergencyStatus()
  const qc = useQueryClient()
  if (!data || data.running === 0) return null

  async function stopAll() {
    await api.emergencyStop()
    qc.invalidateQueries({ queryKey: ['tasks'] })
    qc.invalidateQueries({ queryKey: ['emergencyStatus'] })
  }

  return (
    <div className="mb-4 flex animate-fade-in items-center gap-3 rounded-xl border border-status-red/30 bg-status-red/10 px-4 py-3 text-status-red">
      <AlertTriangle size={16} className="shrink-0" />
      <span className="flex-1 font-mono text-sm">
        {data.running} task{data.running !== 1 ? 's' : ''} running
        {data.queued > 0 ? `, ${data.queued} queued` : ''}
      </span>
      <button
        type="button"
        onClick={stopAll}
        className="flex items-center gap-1.5 rounded-lg bg-status-red/20 px-3 py-1 font-mono text-sm transition-colors hover:bg-status-red/30"
      >
        <Square size={12} /> Stop all
      </button>
    </div>
  )
}

// ─── Task Detail Drawer ────────────────────────────────────────────────────

function TaskDetailDrawer({
  taskId,
  onClose,
}: {
  taskId: string
  onClose: () => void
}) {
  const { data, isLoading } = useTask(taskId)
  const qc = useQueryClient()
  const task = data?.task as Task | undefined
  const tools = data?.tools as
    | Array<{
        tool_name: string
        ts: string
        duration_ms: number | null
        error: string | null
      }>
    | undefined

  async function cancel() {
    await api.cancelTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  async function approve() {
    await api.approveTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  async function rerun() {
    await api.rerunTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }
  async function remove() {
    await api.deleteTask(taskId)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    onClose()
  }

  return (
    <Sheet open title={task?.title ?? 'Task'} onClose={onClose}>
      {isLoading || !task ? (
        <div className="h-32 animate-pulse rounded bg-surface-2" />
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
              <p className="mt-0.5 font-mono text-text-dim">
                {relTime(task.started_at)}
              </p>
            </div>
            {task.cwd && (
              <div className="col-span-2">
                <span className="kicker">CWD</span>
                <p className="mt-0.5 truncate font-mono text-text-dim">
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
            <p className="whitespace-pre-wrap rounded-lg bg-surface-2 p-3 text-text-dim text-xs">
              {task.prompt}
            </p>
          </div>

          {(tools?.length ?? 0) > 0 && (
            <div>
              <p className="kicker mb-2">Recent Tool Calls</p>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {tools?.map((t) => (
                  <div
                    key={`${t.tool_name}-${t.ts}`}
                    className="flex items-center gap-2 border-border/40 border-b py-1 text-xs"
                  >
                    <span className="shrink-0 font-mono text-text-subtle">
                      {new Date(t.ts).toLocaleTimeString()}
                    </span>
                    <span
                      className={`font-mono ${t.error ? 'text-status-red' : 'text-accent'}`}
                    >
                      {t.tool_name}
                    </span>
                    {t.duration_ms != null && (
                      <span className="ml-auto text-text-subtle">
                        {t.duration_ms}ms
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
                className="flex items-center gap-1.5 rounded-lg bg-accent/10 px-3 py-1.5 font-mono text-accent text-xs transition-colors hover:bg-accent/20"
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
                className="flex items-center gap-1.5 rounded-lg bg-surface-2 px-3 py-1.5 font-mono text-text-subtle text-xs transition-colors hover:bg-border"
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

// ─── Task Card ─────────────────────────────────────────────────────────────

function TaskCard({ task, onClick }: { task: Task; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-lg border border-border/50 bg-surface-2 px-3 py-2.5 text-left transition-colors hover:bg-border"
    >
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 truncate text-text text-xs">{task.title}</span>
        {task.consecutive_failures >= 3 && (
          <Badge color="red">{task.consecutive_failures}×</Badge>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate font-mono text-text-subtle text-xs">
          {task.cwd?.replace(/^\/(?:home|Users)\/[^/]+/, '~') ?? '—'}
        </span>
        <span className="text-text-subtle text-xs">
          {relTime(task.started_at ?? task.created_at)}
        </span>
      </div>
    </button>
  )
}

// ─── Task Board ─────────────────────────────────────────────────────────────

const LANES: Array<{ status: string; label: string }> = [
  { status: 'awaiting_approval', label: 'Approval' },
  { status: 'pending', label: 'Pending' },
  { status: 'running', label: 'Running' },
  { status: 'completed', label: 'Done' },
  { status: 'failed', label: 'Failed' },
]

export function TaskBoard() {
  const { data, isLoading } = useTasks()
  const [selected, setSelected] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const qc = useQueryClient()

  if (isLoading) return <SkeletonCard />
  const tasks = (data?.tasks ?? []) as Task[]

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Task Board</CardTitle>
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="font-mono text-accent text-xs transition-colors hover:text-accent/80"
            >
              + New Task
            </button>
          </div>
        </CardHeader>
        <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-5">
          {LANES.map(({ status, label }) => {
            const lane = tasks.filter((t) => t.status === status)
            return (
              <div key={status}>
                <div className="mb-2 flex items-center gap-2">
                  <span className="font-mono text-text-subtle text-xs">
                    {label}
                  </span>
                  {lane.length > 0 && (
                    <Badge color="neutral">{lane.length}</Badge>
                  )}
                </div>
                <div className="space-y-2">
                  {lane.map((t) => (
                    <TaskCard
                      key={t.task_id}
                      task={t}
                      onClick={() => setSelected(t.task_id)}
                    />
                  ))}
                  {lane.length === 0 && (
                    <p className="py-2 text-center text-text-subtle/50 text-xs">
                      —
                    </p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </Card>
      {selected && (
        <TaskDetailDrawer taskId={selected} onClose={() => setSelected(null)} />
      )}
      {composing && (
        <TaskComposerSheet
          onClose={() => setComposing(false)}
          onCreated={() => {
            qc.invalidateQueries({ queryKey: ['tasks'] })
            setComposing(false)
          }}
        />
      )}
    </>
  )
}

// ─── Task Composer ─────────────────────────────────────────────────────────

function TaskComposerSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}) {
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

  async function submit(e: React.FormEvent) {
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

  const inputCls =
    'w-full bg-surface-2 border border-border rounded-lg px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:outline-none focus:border-accent/50'
  const selectCls = inputCls

  return (
    <Sheet open title="New Task" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="task-title" className="kicker mb-1 block">
            Title
          </label>
          <input
            id="task-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional — defaults to first 60 chars of prompt"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="task-prompt" className="kicker mb-1 block">
            Prompt *
          </label>
          <textarea
            id="task-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={5}
            required
            placeholder="What should Claude do?"
            className={`${inputCls} resize-none`}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="task-cwd" className="kicker mb-1 block">
              CWD
            </label>
            <input
              id="task-cwd"
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
              placeholder="~/Projects/..."
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="task-model" className="kicker mb-1 block">
              Model
            </label>
            <select
              id="task-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className={selectCls}
            >
              <option value="">Default</option>
              <option value="claude-opus-4-7">claude-opus-4-7</option>
              <option value="claude-sonnet-4-6">claude-sonnet-4-6</option>
              <option value="claude-haiku-4-5-20251001">
                claude-haiku-4-5
              </option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="task-priority" className="kicker mb-1 block">
              Priority
            </label>
            <select
              id="task-priority"
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as 'high' | 'medium' | 'low')
              }
              className={selectCls}
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div>
            <label htmlFor="task-risk" className="kicker mb-1 block">
              Risk
            </label>
            <select
              id="task-risk"
              value={riskLevel}
              onChange={(e) =>
                setRiskLevel(e.target.value as 'low' | 'medium' | 'high')
              }
              className={selectCls}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
          <div>
            <label htmlFor="task-mode" className="kicker mb-1 block">
              Mode
            </label>
            <select
              id="task-mode"
              value={executionMode}
              onChange={(e) =>
                setExecutionMode(e.target.value as 'stream' | 'classic')
              }
              className={selectCls}
            >
              <option value="stream">Stream</option>
              <option value="classic">Classic</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="task-quadrant" className="kicker mb-1 block">
            Quadrant
          </label>
          <select
            id="task-quadrant"
            value={quadrant}
            onChange={(e) => setQuadrant(e.target.value)}
            className={selectCls}
          >
            <option value="">None</option>
            <option value="do">Do (urgent + important)</option>
            <option value="schedule">Schedule (not urgent + important)</option>
            <option value="delegate">Delegate (urgent + not important)</option>
            <option value="archive">
              Archive (not urgent + not important)
            </option>
          </select>
        </div>
        <div className="flex gap-6">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e) => setRequiresApproval(e.target.checked)}
              className="rounded border-border bg-surface-2 text-accent"
            />
            <span>Requires approval before running</span>
          </label>
          <label
            className="flex cursor-pointer items-center gap-2 text-sm text-text"
            title="Runs the task but skips any destructive actions"
          >
            <input
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
              className="rounded border-border bg-surface-2 text-accent"
            />
            <span>Dry run</span>
          </label>
        </div>
        {error && <p className="text-status-red text-xs">{error}</p>}
        <button
          type="submit"
          disabled={saving || !prompt.trim()}
          className="w-full rounded-lg bg-accent/20 py-2 font-mono text-accent text-sm transition-colors hover:bg-accent/30 disabled:opacity-40"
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

// ─── Schedules Card ────────────────────────────────────────────────────────

export function SchedulesCard() {
  const { data, isLoading } = useSchedules()
  const [composing, setComposing] = useState(false)
  const qc = useQueryClient()
  const schedules = (data?.schedules ?? []) as Schedule[]

  if (isLoading) return <SkeletonCard />

  async function toggleEnabled(s: Schedule) {
    await api.updateSchedule(s.schedule_id, { enabled: !s.enabled })
    qc.invalidateQueries({ queryKey: ['schedules'] })
  }
  async function remove(id: string) {
    await api.deleteSchedule(id)
    qc.invalidateQueries({ queryKey: ['schedules'] })
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Schedules</CardTitle>
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="font-mono text-accent text-xs transition-colors hover:text-accent/80"
            >
              + New Schedule
            </button>
          </div>
        </CardHeader>
        {schedules.length === 0 ? (
          <EmptyState
            message="No schedules"
            detail="Create a schedule to run tasks on a cron."
          />
        ) : (
          <div className="mt-2 space-y-2">
            {schedules.map((s) => (
              <div
                key={s.schedule_id}
                className="flex items-center gap-3 rounded-lg border border-border/50 bg-surface-2 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-text">{s.title}</p>
                  <p className="font-mono text-text-subtle text-xs">
                    {s.cron} · next {relTime(s.next_fire_at)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleEnabled(s)}
                  className={`rounded px-2 py-0.5 font-mono text-xs transition-colors ${s.enabled ? 'bg-status-green/15 text-status-green' : 'text-text-subtle hover:text-text-dim'}`}
                >
                  {s.enabled ? 'on' : 'off'}
                </button>
                <button
                  type="button"
                  onClick={() => remove(s.schedule_id)}
                  className="text-text-subtle transition-colors hover:text-status-red"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
      {composing && (
        <ScheduleComposerSheet
          onClose={() => setComposing(false)}
          onCreated={() => {
            qc.invalidateQueries({ queryKey: ['schedules'] })
            setComposing(false)
          }}
        />
      )}
    </>
  )
}

// ─── Schedule Composer ─────────────────────────────────────────────────────

function ScheduleComposerSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}) {
  const [title, setTitle] = useState('')
  const [minute, setMinute] = useState('0')
  const [hour, setHour] = useState('9')
  const [dows, setDows] = useState<number[]>([1, 2, 3, 4, 5])
  const [prompt, setPrompt] = useState('')
  const [cwd, setCwd] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const dowLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const cron = `${minute} ${hour} * * ${dows.sort().join(',')}`
  const next3 =
    dows.length > 0
      ? (() => {
          const results: string[] = []
          let from = new Date()
          for (let i = 0; i < 3; i++) {
            const n = nextFireAt(cron, from)
            if (!n) break
            results.push(
              n.toLocaleString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }),
            )
            from = new Date(n.getTime() + 60_000)
          }
          return results
        })()
      : []

  function toggleDow(d: number) {
    setDows((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
    )
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!prompt.trim()) {
      setError('Prompt is required')
      return
    }
    if (dows.length === 0) {
      setError('Select at least one day')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api.createSchedule({
        title: title || prompt.slice(0, 60),
        cron,
        prompt,
        cwd: cwd || undefined,
      })
      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create schedule')
      setSaving(false)
    }
  }

  return (
    <Sheet open title="New Schedule" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="sched-title" className="kicker mb-1 block">
            Title
          </label>
          <input
            id="sched-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Daily standup, weekly review…"
            className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-accent/50 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sched-hour" className="kicker mb-2 block">
            Schedule
          </label>
          <div className="mb-3 flex items-end gap-3">
            <div>
              <span className="mb-1 block text-text-subtle text-xs">
                Hour (0–23)
              </span>
              <input
                id="sched-hour"
                type="number"
                min={0}
                max={23}
                value={hour}
                onChange={(e) => setHour(e.target.value)}
                className="w-16 rounded-lg border border-border bg-surface-2 px-2 py-1.5 font-mono text-sm text-text focus:border-accent/50 focus:outline-none"
              />
            </div>
            <div>
              <span className="mb-1 block text-text-subtle text-xs">
                Minute (0–59)
              </span>
              <input
                type="number"
                min={0}
                max={59}
                value={minute}
                onChange={(e) => setMinute(e.target.value)}
                className="w-16 rounded-lg border border-border bg-surface-2 px-2 py-1.5 font-mono text-sm text-text focus:border-accent/50 focus:outline-none"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {dowLabels.map((l, d) => (
              <button
                key={l}
                type="button"
                onClick={() => toggleDow(d)}
                className={`rounded px-2.5 py-1 font-mono text-xs transition-colors ${dows.includes(d) ? 'bg-accent/20 text-accent' : 'bg-surface-2 text-text-subtle hover:text-text-dim'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <p className="mt-2 font-mono text-text-subtle text-xs">
            cron: <span className="text-text">{cron}</span>
          </p>
          {next3.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {next3.map((d, i) => (
                <p key={d} className="text-text-subtle text-xs">
                  Next{i > 0 ? ` +${i}` : ''}: {d}
                </p>
              ))}
            </div>
          )}
        </div>
        <div>
          <label htmlFor="sched-prompt" className="kicker mb-1 block">
            Prompt *
          </label>
          <textarea
            id="sched-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
            required
            className="w-full resize-none rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-accent/50 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sched-cwd" className="kicker mb-1 block">
            CWD
          </label>
          <input
            id="sched-cwd"
            value={cwd}
            onChange={(e) => setCwd(e.target.value)}
            placeholder="~/Projects/…"
            className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-accent/50 focus:outline-none"
          />
        </div>
        {error && <p className="text-status-red text-xs">{error}</p>}
        <button
          type="submit"
          disabled={saving || !prompt.trim() || dows.length === 0}
          className="w-full rounded-lg bg-accent/20 py-2 font-mono text-accent text-sm transition-colors hover:bg-accent/30 disabled:opacity-40"
        >
          {saving ? 'Creating…' : 'Create Schedule'}
        </button>
      </form>
    </Sheet>
  )
}

// ─── Decisions Card ─────────────────────────────────────────────────────────

export function DecisionsCard() {
  const { data, isLoading } = useDecisions('pending')
  const { data: resolvedData } = useDecisions('answered')
  const [showResolved, setShowResolved] = useState(false)
  const qc = useQueryClient()

  const pending = (data?.decisions ?? []) as Decision[]
  const resolved = (resolvedData?.decisions ?? []) as Decision[]

  if (isLoading) return <SkeletonCard />

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>Decisions</CardTitle>
          {pending.length > 0 && <Badge color="amber">{pending.length}</Badge>}
        </div>
      </CardHeader>
      {pending.length === 0 && resolved.length === 0 ? (
        <EmptyState
          message="No pending decisions"
          detail="DECISION: markers in session output appear here."
        />
      ) : (
        <div className="mt-2 space-y-2">
          {pending.map((d) => (
            <DecisionRow
              key={d.decision_id}
              decision={d}
              onResolved={() =>
                qc.invalidateQueries({ queryKey: ['decisions'] })
              }
            />
          ))}
          {resolved.length > 0 && (
            <button
              type="button"
              onClick={() => setShowResolved((v) => !v)}
              className="mt-2 flex w-full items-center gap-1.5 border-border/40 border-t pt-2 text-text-subtle text-xs transition-colors hover:text-text-dim"
            >
              {showResolved ? (
                <ChevronDown size={13} />
              ) : (
                <ChevronRight size={13} />
              )}
              {resolved.length} resolved
            </button>
          )}
          {showResolved &&
            resolved.map((d) => (
              <div
                key={d.decision_id}
                className="rounded-lg bg-surface-2/50 px-3 py-2 opacity-60"
              >
                <p className="truncate text-text-subtle text-xs">{d.prompt}</p>
              </div>
            ))}
        </div>
      )}
    </Card>
  )
}

function DecisionRow({
  decision,
  onResolved,
}: {
  decision: Decision
  onResolved: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [answer, setAnswer] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    if (!answer.trim()) return
    setSaving(true)
    await api.answerDecision(decision.decision_id, answer)
    onResolved()
  }
  async function dismiss() {
    setSaving(true)
    await api.dismissDecision(decision.decision_id)
    onResolved()
  }

  return (
    <div className="overflow-hidden rounded-lg border border-status-amber/30 bg-status-amber/5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-status-amber/10"
      >
        {expanded ? (
          <ChevronDown
            size={13}
            className="mt-0.5 shrink-0 text-status-amber"
          />
        ) : (
          <ChevronRight
            size={13}
            className="mt-0.5 shrink-0 text-status-amber"
          />
        )}
        <span className="flex-1 truncate text-text text-xs">
          {decision.prompt}
        </span>
        <span className="shrink-0 text-text-subtle text-xs">
          {relTime(decision.created_at)}
        </span>
      </button>
      {expanded && (
        <div className="space-y-2 px-3 pb-3">
          {decision.session_title && (
            <p className="text-text-subtle text-xs">
              Session: {decision.session_title}
            </p>
          )}
          <textarea
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            rows={3}
            placeholder="Your answer…"
            className="w-full resize-none rounded-lg border border-border bg-surface-2 px-3 py-2 text-text text-xs focus:border-accent/50 focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={saving || !answer.trim()}
              className="flex-1 rounded-lg bg-accent/20 py-1.5 font-mono text-accent text-xs transition-colors hover:bg-accent/30 disabled:opacity-40"
            >
              Answer
            </button>
            <button
              type="button"
              onClick={dismiss}
              disabled={saving}
              className="rounded-lg bg-surface-2 px-3 py-1.5 font-mono text-text-subtle text-xs transition-colors hover:bg-border disabled:opacity-40"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Inbox Card ──────────────────────────────────────────────────────────────

export function InboxCard() {
  const { data, isLoading } = useInbox(false)
  const qc = useQueryClient()
  const messages = (data?.messages ?? []) as InboxMessage[]
  const unread = data?.unread_count ?? 0

  if (isLoading) return <SkeletonCard />

  async function markRead(id: string) {
    await api.markInboxRead(id)
    qc.invalidateQueries({ queryKey: ['inbox'] })
  }
  async function remove(id: string) {
    await api.deleteInboxMessage(id)
    qc.invalidateQueries({ queryKey: ['inbox'] })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>Inbox</CardTitle>
          {unread > 0 && <Badge color="cyan">{unread}</Badge>}
        </div>
      </CardHeader>
      {messages.length === 0 ? (
        <EmptyState
          message="Inbox empty"
          detail="INBOX: markers in session output appear here."
        />
      ) : (
        <div className="mt-2 space-y-1">
          {messages.map((m) => (
            <div
              key={m.message_id}
              className={`flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors ${m.read ? 'opacity-50' : 'bg-surface-2'}`}
            >
              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs ${m.read ? 'text-text-subtle' : 'text-text'} truncate`}
                >
                  {m.body}
                </p>
                {m.session_title && (
                  <p className="mt-0.5 truncate text-text-subtle/70 text-xs">
                    {m.session_title}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-text-subtle text-xs">
                {relTime(m.created_at)}
              </span>
              {!m.read && (
                <button
                  type="button"
                  onClick={() => markRead(m.message_id)}
                  className="shrink-0 text-text-subtle text-xs transition-colors hover:text-text-dim"
                >
                  ✓
                </button>
              )}
              <button
                type="button"
                onClick={() => remove(m.message_id)}
                className="shrink-0 text-text-subtle transition-colors hover:text-status-red"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function fmtMin(min: number | null): string {
  if (min == null) return '—'
  if (min < 1) return '<1m'
  if (min < 60) return `${Math.round(min)}m`
  const h = Math.floor(min / 60),
    m = Math.round(min % 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

export function DecisionLatencyCard() {
  const { data, isLoading } = useDecisionLatency('30d')
  if (isLoading) return <SkeletonCard />
  if (!data || data.low_sample)
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle>Decision Latency</CardTitle>
        </CardHeader>
        <EmptyState
          message="Insufficient data"
          detail="Need at least 5 answered decisions."
        />
      </Card>
    )
  const histMax = Math.max(...data.histogram.map((b) => b.count), 1)
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Decision Latency</CardTitle>
          {data.pending_past_p95 > 0 && (
            <span className="font-mono text-status-amber text-xs">
              {data.pending_past_p95} past SLA
            </span>
          )}
        </div>
      </CardHeader>
      <div className="mb-3 flex gap-6">
        <div>
          <span className="kicker">p50</span>
          <p className="font-bold font-mono text-2xl text-text">
            {fmtMin(data.p50_min)}
          </p>
        </div>
        <div>
          <span className="kicker">p95</span>
          <p className="font-bold font-mono text-2xl text-text-dim">
            {fmtMin(data.p95_min)}
          </p>
        </div>
        <div>
          <span className="kicker">max</span>
          <p className="font-bold font-mono text-2xl text-text-subtle">
            {fmtMin(data.max_min)}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        {data.histogram
          .filter((b) => b.count > 0)
          .map((b) => (
            <div key={b.bucket} className="flex items-center gap-2 text-xs">
              <span className="w-14 shrink-0 font-mono text-text-subtle">
                {b.bucket}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.round((b.count / histMax) * 100)}%` }}
                />
              </div>
              <span className="w-6 shrink-0 text-right font-mono text-text-subtle">
                {b.count}
              </span>
            </div>
          ))}
      </div>
    </Card>
  )
}
