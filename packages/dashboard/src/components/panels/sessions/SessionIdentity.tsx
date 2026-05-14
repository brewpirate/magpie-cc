import type { Session } from '@helios/core'
import { ChevronDown, Copy } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/components/ui/utils'
import {
  fmtCost,
  fmtTokens,
  shortCwd,
  shortModel,
  splitCwd,
} from '@/lib/format'

const MS_PER_SECOND = 1_000
const MS_PER_MINUTE = 60 * MS_PER_SECOND
const MS_PER_HOUR = 60 * MS_PER_MINUTE

/**
 * Long-running session span formatter. Sessions can run minutes or 24h+, so
 * the unit picker has to span both ends; we drop seconds past the one-minute
 * boundary because per-second resolution stops being useful when reading the
 * header.
 */
function formatSpan(startedAt: string | null, endedAt: string | null): string {
  if (startedAt == null) return '—'
  const startMs = new Date(startedAt).getTime()
  const endMs = endedAt != null ? new Date(endedAt).getTime() : Date.now()
  const ms = Math.max(0, endMs - startMs)
  if (ms < MS_PER_MINUTE) {
    return `${Math.round(ms / MS_PER_SECOND)}s`
  }
  if (ms < MS_PER_HOUR) {
    const minutes = Math.floor(ms / MS_PER_MINUTE)
    const seconds = Math.round((ms % MS_PER_MINUTE) / MS_PER_SECOND)
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`
  }
  const hours = Math.floor(ms / MS_PER_HOUR)
  const minutes = Math.round((ms % MS_PER_HOUR) / MS_PER_MINUTE)
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

function formatStartedAt(startedAt: string | null): string {
  if (startedAt == null) return '—'
  const date = new Date(startedAt)
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export interface SessionIdentityProps {
  session: Session
  eventCount: number | undefined
  liveState: 'connecting' | 'live' | 'idle' | 'off'
  /** Slot for the inline-editable title component (kept where it already lives) */
  titleSlot: React.ReactNode
  /** Slot for the tag row + add-tag picker (kept where it already lives) */
  tagSlot: React.ReactNode
  /** Slot for the session picker dropdown (recent sessions list) */
  sessionPickerSlot: React.ReactNode
}

/**
 * Rich identity strip for the session detail page — modeled on the reference
 * dashboard's top-of-page summary. Fields render only when their underlying
 * value is present, so a brand-new session with no end time still looks
 * complete; the cost line is sourced from the persisted `cost_usd` rather
 * than recomputed.
 *
 * Editable title, tag picker, and session-picker logic stay where they
 * already live on the parent route — we accept them as slots so this
 * component stays free of mutation-state and useQuery wiring.
 */
export function SessionIdentity({
  session,
  eventCount,
  liveState,
  titleSlot,
  tagSlot,
  sessionPickerSlot,
}: SessionIdentityProps) {
  const projectLeaf = splitCwd(session.cwd).name
  const branch = session.git_branch ?? 'HEAD'
  const span = formatSpan(session.started_at, session.ended_at)
  const startedAtLabel = formatStartedAt(session.started_at)

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground uppercase tracking-widest">
            <span>Session</span>
            {sessionPickerSlot}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-semibold text-base text-foreground">
              {projectLeaf === '—' ? 'unknown' : projectLeaf}
            </span>
            <span className="font-mono text-primary text-sm">{branch}</span>
            {session.model != null && (
              <Badge color="neutral" className="font-mono text-[11px]">
                {shortModel(session.model)}
              </Badge>
            )}
          </div>

          <div className="text-foreground text-sm">{titleSlot}</div>

          <div className="font-mono text-muted-foreground text-xs">
            {shortCwd(session.cwd)}
          </div>

          {tagSlot}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-muted-foreground text-xs">
            <span>{startedAtLabel}</span>
            <span aria-hidden>·</span>
            <span>{span}</span>
            {eventCount != null && (
              <>
                <span aria-hidden>·</span>
                <span>{eventCount.toLocaleString()} events</span>
              </>
            )}
            {session.error_count > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="text-status-red">
                  {session.error_count} errors
                </span>
              </>
            )}
            {session.cost_usd != null && (
              <>
                <span aria-hidden>·</span>
                <span className="text-status-green">
                  {fmtCost(session.cost_usd)}
                </span>
              </>
            )}
            {session.total_tokens > 0 && (
              <>
                <span aria-hidden>·</span>
                <span>{fmtTokens(session.total_tokens)} tok</span>
              </>
            )}
          </div>

          <SessionIdLine sessionId={session.session_id} />
        </div>

        <div className="shrink-0">
          <LiveIndicator state={liveState} />
        </div>
      </div>
    </div>
  )
}

function SessionIdLine({ sessionId }: { sessionId: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          .writeText(sessionId)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {})
      }}
      className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground/70 transition-colors hover:text-foreground"
      title="Copy full session id"
    >
      <span>{sessionId}</span>
      <Copy size={11} aria-hidden />
      {copied && <span className="text-status-green">copied</span>}
    </button>
  )
}

function LiveIndicator({
  state,
}: {
  state: 'connecting' | 'live' | 'idle' | 'off'
}) {
  if (state === 'off') return null
  let label = 'idle'
  if (state === 'connecting') label = 'connecting'
  else if (state === 'live') label = 'live'
  let dotClass = 'bg-muted-foreground/60'
  if (state === 'live') dotClass = 'bg-status-green animate-pulse'
  else if (state === 'connecting') dotClass = 'bg-status-amber animate-pulse'
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground text-xs">
      <span className={cn('size-1.5 rounded-full', dotClass)} />
      {label}
    </span>
  )
}

/**
 * Compact session-picker button — chevron + short id. Click handler is
 * supplied by the parent route so the recent-sessions list opens/closes from
 * that scope (where the query already lives).
 */
export function SessionPickerButton({
  sessionId,
  open,
  onClick,
}: {
  sessionId: string
  open: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-muted-foreground text-xs transition-colors hover:bg-border"
    >
      {sessionId.slice(0, 8)}…
      <ChevronDown
        size={12}
        className={
          open ? 'rotate-180 transition-transform' : 'transition-transform'
        }
      />
    </button>
  )
}

/**
 * Recent-sessions dropdown body — the picker list that hangs off the
 * SessionPickerButton. Lives in the identity strip but the data fetch
 * stays on the route.
 */
export function SessionPickerList({
  recentSessions,
  onPick,
}: {
  recentSessions: Array<{
    session_id: string
    cwd: string | null
    started_at: string | null
    total_tokens: number
  }>
  onPick: (sessionId: string) => void
}) {
  return (
    <div className="mt-3 border-border border-t pt-3">
      <div className="mb-2 font-mono text-muted-foreground text-xs">
        Recent sessions
      </div>
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {recentSessions.length === 0 && (
          <div className="text-muted-foreground text-xs">Loading…</div>
        )}
        {recentSessions.map((session) => (
          <button
            type="button"
            key={session.session_id}
            onClick={() => onPick(session.session_id)}
            className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left font-mono text-xs transition-colors hover:bg-muted"
          >
            <span className="shrink-0 text-muted-foreground">
              {session.session_id.slice(0, 8)}
            </span>
            <span className="flex-1 truncate text-muted-foreground">
              {shortCwd(session.cwd)}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
