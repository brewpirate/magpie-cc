import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { SessionDetailResponseSchema } from '@/lib/schemas'

const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3600
const TOKENS_THOUSAND = 1_000
const TOKENS_MILLION = 1_000_000
const STATS_POLL_MS = 5_000
const COST_DISPLAY_THRESHOLD = 0.01

type SessionStatus = 'starting' | 'running' | 'ended'

interface SessionStatsBarProps {
  /**
   * Pre-generated UUID passed to `claude --session-id <uuid>` at launch.
   * `null` when no tracked claude session is associated with this terminal —
   * either nothing has been launched, or the user typed `claude` directly
   * (bypassing the project picker).
   */
  sessionId: string | null
  /**
   * Optional label shown alongside the session id. Used to disambiguate
   * stacked strips when multiple terminals are open — typically the short
   * cwd of the tab.
   */
  label?: string
  /**
   * Whether this strip corresponds to the currently focused terminal tab.
   * Active strips render a left accent stripe and brighter foreground.
   */
  isActive?: boolean
  /**
   * Click handler to focus this strip's terminal tab. When provided, the
   * strip renders as a button-row; when omitted, it's a plain status panel.
   */
  onClick?: () => void
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR)
  const minutes = Math.floor(
    (totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE,
  )
  const seconds = totalSeconds % SECONDS_PER_MINUTE
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

function formatTokens(count: number): string {
  if (count >= TOKENS_MILLION) return `${(count / TOKENS_MILLION).toFixed(1)}M`
  if (count >= TOKENS_THOUSAND)
    return `${(count / TOKENS_THOUSAND).toFixed(1)}k`
  return String(count)
}

function formatCost(usd: number | null | undefined): string {
  if (usd === null || usd === undefined) return '—'
  if (usd < COST_DISPLAY_THRESHOLD) return '<$0.01'
  return `$${usd.toFixed(2)}`
}

function StatusBadge({ status }: { status: SessionStatus }) {
  if (status === 'starting') {
    return (
      <span className="rounded border border-[#f59e0b]/30 bg-[#f59e0b]/10 px-2 py-0.5 text-[#f59e0b]">
        starting…
      </span>
    )
  }
  if (status === 'running') {
    return (
      <span className="rounded border border-[#10b981]/30 bg-[#10b981]/10 px-2 py-0.5 text-[#10b981]">
        ● running
      </span>
    )
  }
  return (
    <span className="rounded border border-[#5a5a70]/30 bg-[#5a5a70]/10 px-2 py-0.5 text-[#8888a0]">
      ended
    </span>
  )
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-[#5a5a70]">{label}:</span>
      <span className="text-[#e8e8f0]">{value}</span>
    </span>
  )
}

/**
 * Live stats strip rendered below the xterm on the terminal page. Tracks the
 * Claude session launched by the dashboard via `claude --session-id <uuid>` —
 * the UUID is generated client-side at launch so the link is deterministic,
 * not heuristic. Polls `/api/sessions/:id` every 5s; the underlying data lags
 * by up to one JSONL sync cycle (~30s).
 */
export function SessionStatsBar(props: SessionStatsBarProps) {
  const { sessionId, label, isActive, onClick } = props
  const { data, isError, isLoading } = useQuery({
    queryKey: ['terminal-session-stats', sessionId],
    queryFn: () => api.sessionDetails(sessionId ?? ''),
    enabled: sessionId !== null && sessionId.length > 0,
    refetchInterval: STATS_POLL_MS,
    retry: false,
  })

  const session = useMemo(() => {
    if (data === undefined) return null
    const parsed = SessionDetailResponseSchema.safeParse(data)
    return parsed.success ? parsed.data.session : null
  }, [data])

  const [tickCount, setTickCount] = useState(0)
  useEffect(() => {
    if (session === null || session.ended_at !== null) return
    const intervalId = setInterval(() => setTickCount((prev) => prev + 1), 1000)
    return () => clearInterval(intervalId)
  }, [session])
  // setTickCount in the interval above forces a re-render every second so
  // durationLabel recomputes live; tickCount itself is unused — `void`
  // silences the unused-var lint without disabling the rule.
  void tickCount

  if (sessionId === null) {
    return (
      <StatsRow isActive={isActive} onClick={onClick}>
        <span className="text-[#5a5a70]">session stats —</span>
        <span className="text-[#5a5a70]">
          pick a project from the header to start a tracked claude session
        </span>
      </StatsRow>
    )
  }

  const sessionLoaded = session !== null
  const sessionEnded = sessionLoaded && session.ended_at !== null
  // `data` arrived but failed schema validation: a stale "running" badge with
  // all-dash tiles would lie. Treat as not-yet-ready so the badge stays in
  // the "starting…" state until a parseable payload comes back.
  const hasParseFailure = data !== undefined && !sessionLoaded
  const sessionStarting =
    !sessionLoaded && (isLoading || isError || hasParseFailure)

  let status: SessionStatus
  if (sessionStarting) status = 'starting'
  else if (sessionEnded) status = 'ended'
  else status = 'running'

  const durationLabel =
    sessionLoaded && session.started_at !== null
      ? formatDuration(
          new Date(session.ended_at ?? new Date().toISOString()).getTime() -
            new Date(session.started_at).getTime(),
        )
      : '—'

  return (
    <StatsRow isActive={isActive} onClick={onClick}>
      <StatusBadge status={status} />
      <Tile
        label="session"
        value={<code className="text-[#e8e8f0]">{sessionId.slice(0, 8)}</code>}
      />
      {label !== undefined && label.length > 0 && (
        <Tile label="cwd" value={label} />
      )}
      <Tile label="model" value={session?.model ?? '—'} />
      <Tile label="duration" value={durationLabel} />
      <Tile
        label="tokens"
        value={sessionLoaded ? formatTokens(session.total_tokens) : '—'}
      />
      <Tile
        label="effective"
        value={sessionLoaded ? formatTokens(session.effective_tokens) : '—'}
      />
      <Tile label="cost" value={formatCost(session?.cost_usd)} />
      <Tile
        label="errors"
        value={sessionLoaded ? String(session.error_count) : '—'}
      />
    </StatsRow>
  )
}

/**
 * Outer row wrapper for the stats strip. Renders a `<button>` when an
 * `onClick` is supplied (clickable to focus a tab) and a `<div>` otherwise.
 * Active rows render a left accent stripe so they're visible in a stack of
 * many strips.
 */
function StatsRow(props: {
  isActive?: boolean
  onClick?: (() => void) | undefined
  children: React.ReactNode
}) {
  const { isActive, onClick, children } = props
  const baseClass =
    'flex w-full flex-wrap items-center gap-4 border-[#2a2a3d] border-t bg-[#0a0a0f] px-4 py-2 text-left font-mono text-xs'
  const stateClass = isActive
    ? 'border-l-2 border-l-[#4d7cff] text-[#e8e8f0]'
    : 'text-[#8888a0]'
  const hoverClass =
    onClick !== undefined ? 'cursor-pointer hover:bg-[#12121a]' : ''
  const className = `${baseClass} ${stateClass} ${hoverClass}`.trim()

  if (onClick !== undefined) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {children}
      </button>
    )
  }
  return <div className={className}>{children}</div>
}
