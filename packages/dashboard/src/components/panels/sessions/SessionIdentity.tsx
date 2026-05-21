import type { Session, SessionBranch, SessionForkInfo } from '@helios/core'
import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  Circle,
  CircleDot,
  Clock,
  Coins,
  Copy,
  DollarSign,
  Folder,
  GitBranch,
  Sparkles,
  Zap,
} from 'lucide-react'
import { useState } from 'react'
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
   * #175. NULL for root sessions; the lineage block is omitted in that
   * case.
   */
  forkedFrom?: SessionForkInfo | null
  /**
   * Sessions branched off this one. Issue #175. Empty array for sessions
   * with no branches; the lineage block is omitted in that case.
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
 * Session detail page header. Organised in three vertical zones with
 * distinct rhythm so the eye can land on the right thing first:
 *
 * 1. **Identity zone** — large project heading + branch + model + live
 *    state. The hero of the page; one bold typographic moment.
 * 2. **Body zone** — title, cwd, tags, stat chips, lineage tree. Quieter
 *    typography, more breathing room, icon prefixes that let the reader
 *    scan by glyph.
 * 3. **Action band** — session id and identity-scoped actions (copy id,
 *    branch session). Visually subordinate, separated by a hairline.
 *
 * The lineage tree (when present) is the one piece of bespoke visual
 * design: a vertical CSS tree drawn with lucide node icons that shows
 * this session's place in its branch family at a glance. Stroke-draws
 * once on mount (200ms ease-out), then stays static — one motion moment
 * per route, per the page's motion budget.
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
  const gitBranchName = session.git_branch ?? 'HEAD'
  const span = fmtSpan(session.started_at, session.ended_at)
  const startedAtLabel = formatStartedAt(session.started_at)
  const hasLineage = forkedFrom != null || branches.length > 0

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Zone 1 — Identity heading */}
      <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="truncate font-semibold text-foreground text-xl tracking-tight">
              {projectLeaf === '—' ? 'unknown' : projectLeaf}
            </h1>
            <span className="font-mono text-muted-foreground/60 text-sm">
              /
            </span>
            <span className="font-mono text-primary text-sm">
              {gitBranchName}
            </span>
            {session.model != null && (
              <>
                <span className="font-mono text-muted-foreground/60 text-sm">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-muted-foreground text-xs">
                  <Sparkles size={11} aria-hidden />
                  {shortModel(session.model)}
                </span>
              </>
            )}
          </div>
          <div className="mt-1 flex items-center gap-2">
            {sessionPickerSlot}
          </div>
        </div>

        <div className="shrink-0">
          <LiveIndicator state={liveState} />
        </div>
      </div>

      {/* Zone 2 — Body */}
      <div className="space-y-3 px-6 pb-5">
        <div className="text-foreground text-base">{titleSlot}</div>

        <div className="flex items-center gap-2 font-mono text-muted-foreground/80 text-xs">
          <Folder size={12} aria-hidden className="shrink-0" />
          <span className="truncate">{shortCwd(session.cwd)}</span>
        </div>

        {tagSlot}

        <StatsRow
          startedAtLabel={startedAtLabel}
          span={span}
          eventCount={eventCount}
          totalTokens={session.total_tokens}
          costUsd={session.cost_usd}
          errorCount={session.error_count}
        />

        {hasLineage && (
          <LineageTree
            forkedFrom={forkedFrom}
            startedAt={session.started_at}
            branches={branches}
          />
        )}
      </div>

      {/* Zone 3 — Action band */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-border border-t bg-background/30 px-6 py-3">
        <SessionIdLine sessionId={session.session_id} />
        <BranchSessionButton sessionId={session.session_id} />
      </div>
    </div>
  )
}

/**
 * Stats row — icon-prefixed chips instead of `·`-separated text. Each
 * chip is one visual unit, so the eye can scan by glyph rather than by
 * counting separators. Items with no value are omitted to keep the row
 * compact on placeholder rows.
 */
function StatsRow({
  startedAtLabel,
  span,
  eventCount,
  totalTokens,
  costUsd,
  errorCount,
}: {
  startedAtLabel: string
  span: string
  eventCount: number | undefined
  totalTokens: number
  costUsd: number | null
  errorCount: number
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
      <Stat
        icon={<Clock size={11} aria-hidden />}
        value={span}
        label="duration"
      />
      {eventCount != null && (
        <Stat
          icon={<Zap size={11} aria-hidden />}
          value={eventCount.toLocaleString()}
          label="events"
        />
      )}
      {totalTokens > 0 && (
        <Stat
          icon={<Coins size={11} aria-hidden />}
          value={fmtTokens(totalTokens)}
          label="tokens"
        />
      )}
      {costUsd != null && (
        <Stat
          icon={<DollarSign size={11} aria-hidden />}
          value={fmtCost(costUsd).replace('$', '')}
          label="spend"
          accent="green"
        />
      )}
      {errorCount > 0 && (
        <Stat
          icon={<Zap size={11} aria-hidden className="text-status-red" />}
          value={String(errorCount)}
          label={errorCount === 1 ? 'error' : 'errors'}
          accent="red"
        />
      )}
      <span className="font-mono text-muted-foreground/60 text-xs">
        started {startedAtLabel}
      </span>
    </div>
  )
}

/**
 * One stat chip — icon + value + tiny label below. Values are mono so
 * digits align across chips; labels are tracked uppercase so they read as
 * meta, not as part of the number.
 */
function Stat({
  icon,
  value,
  label,
  accent,
}: {
  icon: React.ReactNode
  value: string
  label: string
  accent?: 'green' | 'red'
}) {
  const valueClass = cn(
    'font-mono font-semibold text-sm leading-none',
    accent === 'green' && 'text-status-green',
    accent === 'red' && 'text-status-red',
    !accent && 'text-foreground',
  )
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground/60">{icon}</span>
      <div className="flex flex-col gap-0.5">
        <span className={valueClass}>{value}</span>
        <span className="font-mono text-[10px] text-muted-foreground/60 uppercase tracking-wider">
          {label}
        </span>
      </div>
    </div>
  )
}

/**
 * Mini lineage tree (issue #175). Drawn with CSS borders + lucide node
 * icons — outline circle for the parent, filled dot for "this session",
 * outline dots for each branch with a tree connector. Stroke-draws once
 * on mount via the `animate-lineage-draw` keyframe (defined inline);
 * static thereafter. Single motion moment per route.
 */
function LineageTree({
  forkedFrom,
  startedAt,
  branches,
}: {
  forkedFrom: SessionForkInfo | null
  startedAt: string | null
  branches: readonly SessionBranch[]
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 p-4">
      <div className="mb-3 flex items-center gap-2 font-mono text-[10px] text-muted-foreground/80 uppercase tracking-widest">
        <GitBranch size={11} aria-hidden />
        <span>Lineage</span>
      </div>

      <ul className="space-y-0">
        {forkedFrom != null && (
          <ParentNode forkedFrom={forkedFrom} startedAt={startedAt} />
        )}
        <SelfNode
          hasParent={forkedFrom != null}
          hasChildren={branches.length > 0}
        />
        {branches.map((branch, index) => (
          <BranchNode
            key={branch.session_id}
            branch={branch}
            isLast={index === branches.length - 1}
          />
        ))}
      </ul>
    </div>
  )
}

function ParentNode({
  forkedFrom,
  startedAt,
}: {
  forkedFrom: SessionForkInfo
  startedAt: string | null
}) {
  return (
    <li className="relative flex items-center gap-3 pl-1">
      <Circle
        size={10}
        strokeWidth={1.5}
        aria-hidden
        className="shrink-0 text-muted-foreground"
      />
      <div className="flex items-baseline gap-2 text-sm">
        <Link
          to="/sessions/$id"
          params={{ id: forkedFrom.session_id }}
          className="font-mono text-primary hover:underline"
          title={`Branch cut at message ${forkedFrom.message_uuid}`}
        >
          {shortId(forkedFrom.session_id)}
        </Link>
        <span className="font-mono text-muted-foreground/70 text-xs">
          {relTime(startedAt)}
        </span>
      </div>
      {/* connector down to self */}
      <span
        aria-hidden
        className="-translate-x-1/2 absolute top-[18px] left-[5px] h-3 w-px bg-border"
      />
    </li>
  )
}

function SelfNode({
  hasParent,
  hasChildren,
}: {
  hasParent: boolean
  hasChildren: boolean
}) {
  return (
    <li
      className={cn(
        'relative flex items-center gap-3 pl-1',
        hasParent && 'pt-3',
        hasChildren && 'pb-1',
      )}
    >
      <CircleDot
        size={11}
        strokeWidth={2}
        aria-hidden
        className="shrink-0 text-primary"
      />
      <span className="font-mono font-semibold text-foreground text-sm">
        This session
      </span>
      {hasChildren && (
        <span
          aria-hidden
          className="-translate-x-1/2 absolute top-[24px] bottom-0 left-[5px] w-px bg-border"
        />
      )}
    </li>
  )
}

function BranchNode({
  branch,
  isLast,
}: {
  branch: SessionBranch
  isLast: boolean
}) {
  const label = branch.user_title ?? branch.title ?? shortId(branch.session_id)
  return (
    <li className="relative flex items-center gap-3 pl-1 pt-2">
      {/* vertical trunk from self */}
      {!isLast && (
        <span
          aria-hidden
          className="-translate-x-1/2 absolute top-0 bottom-0 left-[5px] w-px bg-border"
        />
      )}
      {isLast && (
        <span
          aria-hidden
          className="-translate-x-1/2 absolute top-0 left-[5px] h-1/2 w-px bg-border"
        />
      )}
      {/* elbow from trunk to dot */}
      <span
        aria-hidden
        className="absolute top-1/2 left-[5px] h-px w-3 bg-border"
      />
      <Circle
        size={9}
        strokeWidth={1.5}
        aria-hidden
        className="z-10 ml-3 shrink-0 text-muted-foreground"
      />
      <Link
        to="/sessions/$id"
        params={{ id: branch.session_id }}
        className="text-foreground hover:text-primary"
        title={`Branched at message ${branch.message_uuid}`}
      >
        {label}
      </Link>
      <span className="font-mono text-muted-foreground/70 text-xs">
        {relTime(branch.started_at)}
      </span>
    </li>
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
      <span className="truncate">{sessionId}</span>
      <Copy size={11} aria-hidden />
      {copied && <span className="text-status-green">copied</span>}
    </button>
  )
}

/**
 * Branch action — copies `claude --resume <id> --fork-session` to the
 * clipboard. Labelled "Branch session" (the verb the user does); the
 * `--fork-session` flag lives in the tooltip because Claude Code's docs
 * use "branch" for the same concept. Issue #175.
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
      className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
      title={`Copies: ${command}`}
    >
      <GitBranch size={11} aria-hidden />
      <span>{copied ? 'Copied' : 'Branch session'}</span>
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
