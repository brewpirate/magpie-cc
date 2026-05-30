import { nextFireAt } from '@helios/core'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Input } from '@/components/ui/Input'
import { Sheet } from '@/components/ui/Sheet'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { Textarea } from '@/components/ui/Textarea'
import { useSchedules } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { relTime } from '@/lib/format'

/** Local shape for a recurring schedule as the schedules API returns it; kept inline because the card only lists and toggles these fields and doesn't re-cross a validated server boundary that would warrant a core schema. */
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

/** Slide-over form for creating a recurring scheduled task: lets an operator compose a cron schedule and prompt from the command panel, then reports back via {@link onCreated} so the list refreshes without a page reload. */
function ScheduleComposerSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}): React.ReactElement {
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
            const next = nextFireAt(cron, from)
            if (!next) break
            results.push(
              next.toLocaleString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }),
            )
            from = new Date(next.getTime() + 60_000)
          }
          return results
        })()
      : []

  function toggleDow(day: number): void {
    setDows((prev) =>
      prev.includes(day) ? prev.filter((dow) => dow !== day) : [...prev, day],
    )
  }

  async function submit(e: React.FormEvent): Promise<void> {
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
          <Input
            id="sched-title"
            value={title}
            onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
              setTitle(e.target.value)
            }
            placeholder="Daily standup, weekly review…"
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
              <Input
                id="sched-hour"
                type="number"
                min={0}
                max={23}
                value={hour}
                onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
                  setHour(e.target.value)
                }
                className="w-16 font-mono"
              />
            </div>
            <div>
              <span className="mb-1 block text-muted-foreground text-xs">
                Minute (0–59)
              </span>
              <Input
                type="number"
                min={0}
                max={59}
                value={minute}
                onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
                  setMinute(e.target.value)
                }
                className="w-16 font-mono"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {dowLabels.map((label, dayIndex) => (
              <button
                key={label}
                type="button"
                onClick={(): void => toggleDow(dayIndex)}
                className={`rounded px-2.5 py-1 font-mono text-xs transition-colors ${dows.includes(dayIndex) ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground hover:text-muted-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 font-mono text-muted-foreground text-xs">
            cron: <span className="text-foreground">{cron}</span>
          </p>
          {next3.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {next3.map((dateLabel, fireIndex) => (
                <p key={dateLabel} className="text-muted-foreground text-xs">
                  Next{fireIndex > 0 ? ` +${fireIndex}` : ''}: {dateLabel}
                </p>
              ))}
            </div>
          )}
        </div>
        <div>
          <label htmlFor="sched-prompt" className="kicker mb-1 block">
            Prompt *
          </label>
          <Textarea
            id="sched-prompt"
            value={prompt}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>): void =>
              setPrompt(e.target.value)
            }
            rows={4}
            required
            className="resize-none"
          />
        </div>
        <div>
          <label htmlFor="sched-cwd" className="kicker mb-1 block">
            CWD
          </label>
          <Input
            id="sched-cwd"
            value={cwd}
            onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
              setCwd(e.target.value)
            }
            placeholder="~/Projects/…"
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
 * Tasks-page card displaying all scheduled tasks with cron
 * expressions and toggle/delete controls. Includes a composer
 * sheet for creating new schedules.
 *
 * Lifecycle stays inline because the body owns local `composing`
 * state plus QueryClient-backed mutations (toggle/remove) and the
 * "New Schedule" trigger needs to live in chrome with access to that
 * state. Chrome (title + new-schedule trigger) sits in
 * {@link MagpieCard}.
 */
export function SchedulesCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const { data, isLoading } = useSchedules()
  const [composing, setComposing] = useState(false)
  const qc = useQueryClient()
  const schedules = (data?.schedules ?? []) as Schedule[]

  async function toggleEnabled(schedule: Schedule): Promise<void> {
    await api.updateSchedule(schedule.schedule_id, {
      enabled: !schedule.enabled,
    })
    qc.invalidateQueries({ queryKey: ['schedules'] })
  }
  async function remove(scheduleId: string): Promise<void> {
    await api.deleteSchedule(scheduleId)
    qc.invalidateQueries({ queryKey: ['schedules'] })
  }

  const newScheduleAction = (
    <button
      type="button"
      onClick={(): void => setComposing(true)}
      className="font-mono text-primary text-xs transition-colors hover:text-primary/80"
    >
      + New Schedule
    </button>
  )

  return (
    <>
      <MagpieCard
        id={id}
        title="Schedules"
        actions={newScheduleAction}
        defaultColSpan={3}
        {...gridProps}
      >
        {isLoading && <SkeletonCard />}
        {!isLoading && schedules.length === 0 && (
          <EmptyState
            message="No schedules"
            detail="Create a schedule to run tasks on a cron."
          />
        )}
        {!isLoading && schedules.length > 0 && (
          <div className="space-y-2">
            {schedules.map((schedule) => (
              <div
                key={schedule.schedule_id}
                className="flex items-center gap-3 rounded-lg border border-border/50 bg-muted px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground text-sm">
                    {schedule.title}
                  </p>
                  <p className="font-mono text-muted-foreground text-xs">
                    {schedule.cron} · next {relTime(schedule.next_fire_at)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(): void => {
                    void toggleEnabled(schedule)
                  }}
                  className={`rounded px-2 py-0.5 font-mono text-xs transition-colors ${schedule.enabled ? 'bg-status-green/15 text-status-green' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {schedule.enabled ? 'on' : 'off'}
                </button>
                <button
                  type="button"
                  onClick={(): void => {
                    void remove(schedule.schedule_id)
                  }}
                  className="text-muted-foreground transition-colors hover:text-status-red"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </MagpieCard>
      {composing && (
        <ScheduleComposerSheet
          onClose={(): void => setComposing(false)}
          onCreated={(): void => {
            qc.invalidateQueries({ queryKey: ['schedules'] })
            setComposing(false)
          }}
        />
      )}
    </>
  )
}
