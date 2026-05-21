import type { SessionBranch, SessionForkInfo } from '@helios/core'
import { Link } from '@tanstack/react-router'
import { GitBranch } from 'lucide-react'
import { useState } from 'react'
import { relTime } from '@/lib/format'

export interface LineageCardProps {
  /** The session whose lineage we're rendering */
  sessionId: string
  /**
   * The session's own `started_at` — used to label "when this branch began"
   * on the branched-from line. Null is rendered as an em-dash.
   */
  startedAt: string | null
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
}

function branchLabel(branch: SessionBranch): string {
  return branch.user_title ?? branch.title ?? shortId(branch.session_id)
}

function shortId(id: string): string {
  return id.slice(0, 8)
}

/**
 * Session branch-lineage card (issue #175). Renders nothing for sessions
 * that are neither branches nor roots — keeps the page compact for the
 * common case. The card visually matches {@link SessionIdentity} so it
 * reads as a continuation of the session header rather than a separate
 * widget. Terminology is unified around "branch" (verb and noun) to
 * match Claude Code's `/branch` slash command and documentation; the
 * `--fork-session` CLI flag is hidden behind the action button.
 */
export function LineageCard({
  sessionId,
  startedAt,
  forkedFrom,
  branches,
}: LineageCardProps) {
  const hasBranches = branches.length > 0
  if (forkedFrom == null && !hasBranches) return null

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <header className="mb-3 flex items-center justify-between gap-4">
        <h2 className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground uppercase tracking-widest">
          <GitBranch size={12} aria-hidden />
          <span>Branches</span>
        </h2>
        <BranchThisSessionButton sessionId={sessionId} />
      </header>

      <div className="space-y-3">
        {forkedFrom != null && (
          <BranchedFromRow forkedFrom={forkedFrom} startedAt={startedAt} />
        )}
        {hasBranches && <BranchesList branches={branches} />}
      </div>
    </section>
  )
}

/**
 * "Branched from <root> · <when>" sentence-style row. The root link uses a
 * tooltip to expose the full message uuid the branch was cut at — kept out
 * of the visible line because the uuid is opaque to readers.
 */
function BranchedFromRow({
  forkedFrom,
  startedAt,
}: {
  forkedFrom: SessionForkInfo
  startedAt: string | null
}) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-foreground text-sm">
      <span className="text-muted-foreground">Branched from</span>
      <Link
        to="/sessions/$id"
        params={{ id: forkedFrom.session_id }}
        className="font-mono text-primary hover:underline"
        title={`Cut at message ${forkedFrom.message_uuid}`}
      >
        {shortId(forkedFrom.session_id)}
      </Link>
      <span className="text-muted-foreground/70">·</span>
      <span className="font-mono text-muted-foreground text-xs">
        {relTime(startedAt)}
      </span>
    </p>
  )
}

/**
 * Renders the branches of this session as a list of links with relative
 * timing. Each row is a sentence fragment that reads cleanly — title (or
 * short id) followed by when the branch began. The branch-point message
 * uuid is metadata, not surfaced here; the parent session's timeline is
 * where it belongs.
 */
function BranchesList({ branches }: { branches: readonly SessionBranch[] }) {
  return (
    <div>
      <p className="mb-1.5 text-muted-foreground text-xs">
        Branches off this session
        <span className="ml-1.5 font-mono text-muted-foreground/60">
          ({branches.length})
        </span>
      </p>
      <ul className="space-y-1">
        {branches.map((branch) => (
          <li
            key={branch.session_id}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm"
          >
            <Link
              to="/sessions/$id"
              params={{ id: branch.session_id }}
              className="text-foreground hover:text-primary"
              title={`Branched at message ${branch.message_uuid}`}
            >
              {branchLabel(branch)}
            </Link>
            <span className="font-mono text-muted-foreground/70 text-xs">
              {relTime(branch.started_at)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Action button — copies `claude --resume <id> --fork-session` to the
 * clipboard. Labelled in the user's vocabulary ("Branch this session")
 * with the literal command exposed via tooltip; the `--fork-session` flag
 * stays out of the user-facing copy because Claude Code's documentation
 * and slash command both use "branch" for the same concept.
 */
function BranchThisSessionButton({ sessionId }: { sessionId: string }) {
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
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
      title={`Copies: ${command}`}
    >
      <GitBranch size={11} aria-hidden />
      <span>{copied ? 'Copied' : 'Branch this session'}</span>
    </button>
  )
}
