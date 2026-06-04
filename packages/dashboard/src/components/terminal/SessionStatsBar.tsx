import type React from 'react'
import { useEffect, useMemo, useState } from 'react'
import { mergeClassNames } from '@/components/ui/utils'
import { useTerminalSessionStats } from '@/hooks/useQueries'
import { fmtCost, fmtSpan, fmtTokens, shortId } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'
import {
  deriveTerminalSessionStatus,
  type TerminalSessionStatus,
} from '@/lib/session-status'

/**
 * Props for {@link SessionStatsBar}. Identifies which tracked claude session
 * the strip mirrors and how it presents within a stack of terminal tabs
 * (active accent, click-to-focus).
 */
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

/**
 * Renders the colour-coded lifecycle badge at the left of the stats strip so a
 * glance tells whether the tracked claude session is still spinning up
 * (starting / no events yet, amber), actively producing events (running,
 * green), or finished (ended, muted). Maps the four
 * {@link TerminalSessionStatus} states to the design-token status palette.
 */
function StatusBadge({
  status,
}: {
  status: TerminalSessionStatus
}): React.ReactElement {
  // All four badges use the design-token status palette per
  // `react-patterns.md` ("Tailwind Custom Tokens"). Arbitrary `[#hex]`
  // values are banned. Reviewer flagged the existing `starting` branch as
  // a pre-existing violation; fixing all four together keeps the badge
  // function internally consistent. The rest of this file still uses
  // legacy hex values — a separate broken-window pass.
  if (status === 'starting') {
    return (
      <span className="rounded border border-status-amber/30 bg-status-amber/10 px-2 py-0.5 text-status-amber">
        starting…
      </span>
    )
  }
  if (status === 'provisioned') {
    // Less alarming than "starting…": the row exists (placeholder POST
    // succeeded, #155), claude is launched, just hasn't produced any
    // events yet. Amber palette matches the existing "yet to settle" tone.
    return (
      <span className="rounded border border-status-amber/30 bg-status-amber/10 px-2 py-0.5 text-status-amber">
        no events yet
      </span>
    )
  }
  if (status === 'running') {
    return (
      <span className="rounded border border-status-green/30 bg-status-green/10 px-2 py-0.5 text-status-green">
        ● running
      </span>
    )
  }
  return (
    <span className="rounded border border-border bg-muted px-2 py-0.5 text-muted-foreground">
      ended
    </span>
  )
}

/**
 * One labelled metric in the stats strip (e.g. "tokens: 4.2k"). Kept as a
 * tiny local component so every metric in the row shares the same dimmed-label
 * / bright-value styling without each call site repeating the two spans.
 */
function Tile({
  label,
  value,
}: {
  label: string
  value: React.ReactNode
}): React.ReactElement {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-muted-foreground">{label}:</span>
      <span className="text-foreground">{value}</span>
    </span>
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
}): React.ReactElement {
  const { isActive, onClick, children } = props
  const className = mergeClassNames(
    'flex w-full flex-wrap items-center gap-4 border-border border-t bg-background px-4 py-2 text-left font-mono text-xs',
    isActive
      ? 'border-l-2 border-l-primary text-foreground'
      : 'text-muted-foreground',
    onClick !== undefined && 'cursor-pointer hover:bg-card',
  )

  if (onClick !== undefined) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {children}
      </button>
    )
  }
  return <div className={className}>{children}</div>
}

/**
 * Live stats strip rendered below the xterm on the terminal page. Tracks the
 * Claude session launched by the dashboard via `claude --session-id <uuid>` —
 * the UUID is generated client-side at launch so the link is deterministic,
 * not heuristic. Polls `/api/sessions/:id` every 5s; the underlying data lags
 * by up to one JSONL sync cycle (~30s).
 */
export function SessionStatsBar(
  props: SessionStatsBarProps,
): React.ReactElement {
  const { sessionId, label, isActive, onClick } = props
  const { data } = useTerminalSessionStats(sessionId)

  const session = useMemo(() => {
    if (data === undefined) return null
    const parsed = SessionDetailResponseSchema.safeParse(data)
    return parsed.success ? parsed.data.session : null
  }, [data])

  const [tickCount, setTickCount] = useState(0)
  useEffect(() => {
    if (session === null || session.ended_at !== null) return
    const intervalId = setInterval(() => setTickCount((prev) => prev + 1), 1000)
    return (): void => clearInterval(intervalId)
  }, [session])
  // setTickCount in the interval above forces a re-render every second so
  // the live duration label recomputes; tickCount itself is unused — `void`
  // silences the unused-var lint without disabling the rule.
  void tickCount

  if (sessionId === null) {
    return (
      <StatsRow isActive={isActive} onClick={onClick}>
        <span className="text-muted-foreground">session stats —</span>
        <span className="text-muted-foreground">
          pick a project from the header to start a tracked claude session
        </span>
      </StatsRow>
    )
  }

  const sessionLoaded = session !== null
  // P3 / #156 — four-state derivation lives in `lib/session-status.ts`. Pure
  // function so it's testable without React Testing Library; covers the
  // loading-failure cases through `session === null` because TanStack Query
  // with retry: false collapses a 404 to `data: undefined → session null`.
  const status = deriveTerminalSessionStatus(session)

  return (
    <StatsRow isActive={isActive} onClick={onClick}>
      <StatusBadge status={status} />
      <Tile
        label="session"
        value={<code className="text-foreground">{shortId(sessionId)}</code>}
      />
      {label !== undefined && label.length > 0 && (
        <Tile label="cwd" value={label} />
      )}
      <Tile label="model" value={session?.model ?? '—'} />
      <Tile
        label="duration"
        value={
          sessionLoaded ? fmtSpan(session.started_at, session.ended_at) : '—'
        }
      />
      <Tile
        label="tokens"
        value={sessionLoaded ? fmtTokens(session.total_tokens) : '—'}
      />
      <Tile
        label="effective"
        value={sessionLoaded ? fmtTokens(session.effective_tokens) : '—'}
      />
      <Tile label="cost" value={fmtCost(session?.cost_usd)} />
      <Tile
        label="errors"
        value={sessionLoaded ? String(session.error_count) : '—'}
      />
    </StatsRow>
  )
}
