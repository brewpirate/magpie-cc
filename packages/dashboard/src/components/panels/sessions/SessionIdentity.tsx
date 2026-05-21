import type { Session, SessionBranch, SessionForkInfo } from '@helios/core'
import { Link } from '@tanstack/react-router'
import { ChevronDown, Copy, GitBranch } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/components/ui/utils'
import {
  fmtCost,
  fmtSpan,
  fmtTokens,
  relTime,
  shortCwd,
  shortId,
  shortModel,
  splitCwd,
} from '@/lib/format'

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
  /**
   * Immediate-parent pointer if this session was branched from another via
   * `/branch`, `/rewind`, or `claude --resume <id> --fork-session`. Issue
   * #175. NULL for root sessions; the lineage row is omitted in that case.
   */
  forkedFrom?: SessionForkInfo | null
  /**
   * Sessions branched off this one. Issue #175. Empty array for sessions
   * with no branches; the lineage row is omitted in that case.
   */
  branches?: readonly SessionBranch[]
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
  forkedFrom = null,
  branches = [],
  titleSlot,
  tagSlot,
  sessionPickerSlot,
}: SessionIdentityProps) {
  const projectLeaf = splitCwd(session.cwd).name
  const branch = session.git_branch ?? 'HEAD'
  const span = fmtSpan(session.started_at, session.ended_at)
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

          {forkedFrom != null && (
            <BranchedFromLine
              forkedFrom={forkedFrom}
              startedAt={session.started_at}
            />
          )}
          {branches.length > 0 && <BranchesLine branches={branches} />}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <SessionIdLine sessionId={session.session_id} />
            <BranchSessionButton sessionId={session.session_id} />
          </div>
        </div>

        <div className="shrink-0">
          <LiveIndicator state={liveState} />
        </div>
      </div>
    </div>
  )
}

/**
 * "↰ Branched from <root> · <when>" — single line, same muted-mono rhythm
 * as the metadata strip above. The branch-point message uuid lives in the
 * link's tooltip; surfacing it inline would be visual noise without a
 * reader-actionable meaning. Issue #175.
 */
function BranchedFromLine({
  forkedFrom,
  startedAt,
}: {
  forkedFrom: SessionForkInfo
  startedAt: string | null
}) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-mono text-muted-foreground text-xs">
      <GitBranch size={11} aria-hidden className="-rotate-180 self-center" />
      <span>Branched from</span>
      <Link
        to="/sessions/$id"
        params={{ id: forkedFrom.session_id }}
        className="text-primary hover:underline"
        title={`Branch cut at message ${forkedFrom.message_uuid}`}
      >
        {shortId(forkedFrom.session_id)}
      </Link>
      <span aria-hidden>·</span>
      <span>{relTime(startedAt)}</span>
    </p>
  )
}

/**
 * "↳ N branches: <a> · <b> · …" — inline list. Each branch shows its
 * resolved title (user override > ai title > short id) and links to its
 * detail page; the branch-point message uuid lives in the link tooltip.
 * Wraps naturally for sessions with many branches. Issue #175.
 */
function BranchesLine({ branches }: { branches: readonly SessionBranch[] }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-mono text-muted-foreground text-xs">
      <GitBranch size={11} aria-hidden className="self-center" />
      <span>
        {branches.length === 1 ? '1 branch' : `${branches.length} branches`}:
      </span>
      {branches.map((branch, index) => (
        <span key={branch.session_id} className="inline-flex items-baseline">
          <Link
            to="/sessions/$id"
            params={{ id: branch.session_id }}
            className="text-foreground hover:text-primary"
            title={`Branched at message ${branch.message_uuid}`}
          >
            {branch.user_title ?? branch.title ?? shortId(branch.session_id)}
          </Link>
          {index < branches.length - 1 && (
            <span aria-hidden className="ml-1.5">
              ·
            </span>
          )}
        </span>
      ))}
    </p>
  )
}

/**
 * Action chip — copies `claude --resume <id> --fork-session` so the user
 * can paste it in a terminal to branch this session. Labelled in the
 * user's vocabulary ("Branch session"); the `--fork-session` flag is
 * exposed only via the tooltip because Claude Code's docs and slash
 * command both use "branch" for the same concept. Issue #175.
 */
function BranchSessionButton({ sessionId }: { sessionId: string }) {
  const [copied, setCopied] = useState(false)
  const command = `claude --resume ${sessionId} --fork-session`
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          .writeText(command)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {})
      }}
      className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
      title={`Copies: ${command}`}
    >
      <GitBranch size={11} aria-hidden />
      <span>{copied ? 'Copied' : 'Branch session'}</span>
    </button>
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
      {shortId(sessionId)}…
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
              {shortId(session.session_id)}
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
