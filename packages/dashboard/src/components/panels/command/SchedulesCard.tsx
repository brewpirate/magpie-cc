import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Sheet } from '@/components/ui/Sheet'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSchedules } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { relTime } from '@/lib/format'
import { nextFireAt } from '@helios/core'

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
            className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sched-hour" className="kicker mb-2 block">
            Schedule
          </label>
          <div className="mb-3 flex items-end gap-3">
            <div>
              <span className="mb-1 block text-muted-foreground text-xs">
                Hour (0–23)
              </span>
              <input
                id="sched-hour"
                type="number"
                min={0}
                max={23}
                value={hour}
                onChange={(e) => setHour(e.target.value)}
                className="w-16 rounded-lg border border-border bg-muted px-2 py-1.5 font-mono text-sm text-foreground focus:border-primary/50 focus:outline-none"
              />
            </div>
            <div>
              <span className="mb-1 block text-muted-foreground text-xs">
                Minute (0–59)
              </span>
              <input
                type="number"
                min={0}
                max={59}
                value={minute}
                onChange={(e) => setMinute(e.target.value)}
                className="w-16 rounded-lg border border-border bg-muted px-2 py-1.5 font-mono text-sm text-foreground focus:border-primary/50 focus:outline-none"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {dowLabels.map((l, d) => (
              <button
                key={l}
                type="button"
                onClick={() => toggleDow(d)}
                className={`rounded px-2.5 py-1 font-mono text-xs transition-colors ${dows.includes(d) ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground hover:text-muted-foreground'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <p className="mt-2 font-mono text-muted-foreground text-xs">
            cron: <span className="text-foreground">{cron}</span>
          </p>
          {next3.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {next3.map((d, i) => (
                <p key={d} className="text-muted-foreground text-xs">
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
            className="w-full resize-none rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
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
            className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
          />
        </div>
        {error && <p className="text-status-red text-xs">{error}</p>}
        <button
          type="submit"
          disabled={saving || !prompt.trim() || dows.length === 0}
          className="w-full rounded-lg bg-primary/20 py-2 font-mono text-primary text-sm transition-colors hover:bg-primary/30 disabled:opacity-40"
        >
          {saving ? 'Creating…' : 'Create Schedule'}
        </button>
      </form>
    </Sheet>
  )
}

/**
 * Displays all scheduled tasks with cron expressions and toggle/delete controls.
 * Includes a composer sheet for creating new schedules.
 */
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
              className="font-mono text-primary text-xs transition-colors hover:text-primary/80"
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
                className="flex items-center gap-3 rounded-lg border border-border/50 bg-muted px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{s.title}</p>
                  <p className="font-mono text-muted-foreground text-xs">
                    {s.cron} · next {relTime(s.next_fire_at)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleEnabled(s)}
                  className={`rounded px-2 py-0.5 font-mono text-xs transition-colors ${s.enabled ? 'bg-status-green/15 text-status-green' : 'text-muted-foreground hover:text-muted-foreground'}`}
                >
                  {s.enabled ? 'on' : 'off'}
                </button>
                <button
                  type="button"
                  onClick={() => remove(s.schedule_id)}
                  className="text-muted-foreground transition-colors hover:text-status-red"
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
