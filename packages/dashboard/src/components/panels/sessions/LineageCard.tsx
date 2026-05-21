import type { SessionBranch, SessionForkInfo } from '@helios/core'
import { Link } from '@tanstack/react-router'
import { Copy, GitBranch, GitMerge } from 'lucide-react'
import { useState } from 'react'
import { shortId } from '@/lib/format'

export interface LineageCardProps {
  sessionId: string
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
}

function relativeStarted(startedAt: string | null): string {
  if (startedAt == null) return ''
  return new Date(startedAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function branchLabel(branch: SessionBranch): string {
  return branch.user_title ?? branch.title ?? shortId(branch.session_id)
}

/**
 * Session fork-lineage panel (issue #175). Renders nothing when the session
 * is neither a branch nor a root — the page stays compact for the common
 * case. When a branched-from pointer exists we link to the root, gracefully
 * degrading to plain text if the root row is gone (30-day cleanup, per
 * Claude Code's session retention).
 */
export function LineageCard({
  sessionId,
  forkedFrom,
  branches,
}: LineageCardProps) {
  const hasBranches = branches.length > 0
  if (forkedFrom == null && !hasBranches) return null

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center gap-2 font-mono text-[11px] text-muted-foreground uppercase tracking-widest">
        <GitMerge size={12} aria-hidden />
        <span>Lineage</span>
      </div>

      <div className="space-y-3">
        {forkedFrom != null && <BranchedFromLine forkedFrom={forkedFrom} />}
        {hasBranches && <BranchesList branches={branches} />}
      </div>

      <div className="mt-3 border-border border-t pt-3">
        <CopyForkButton sessionId={sessionId} />
      </div>
    </div>
  )
}

function BranchedFromLine({ forkedFrom }: { forkedFrom: SessionForkInfo }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
      <span className="font-mono text-[11px] text-muted-foreground uppercase">
        Branched from
      </span>
      <Link
        to="/sessions/$id"
        params={{ id: forkedFrom.session_id }}
        className="font-mono text-primary hover:underline"
      >
        {shortId(forkedFrom.session_id)}
      </Link>
      <span className="font-mono text-muted-foreground text-xs">at</span>
      <span className="font-mono text-muted-foreground text-xs">
        {shortId(forkedFrom.message_uuid)}
      </span>
    </div>
  )
}

function BranchesList({ branches }: { branches: readonly SessionBranch[] }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 font-mono text-[11px] text-muted-foreground uppercase">
        <GitBranch size={11} aria-hidden />
        <span>Branches ({branches.length})</span>
      </div>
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
            >
              {branchLabel(branch)}
            </Link>
            <span className="font-mono text-muted-foreground text-xs">
              at {shortId(branch.message_uuid)}
            </span>
            {branch.started_at != null && (
              <span className="font-mono text-muted-foreground/70 text-xs">
                · {relativeStarted(branch.started_at)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function CopyForkButton({ sessionId }: { sessionId: string }) {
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
      className="inline-flex items-center gap-2 rounded bg-muted px-2.5 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-border hover:text-foreground"
      title="Copy claude --resume <id> --fork-session to clipboard"
    >
      <Copy size={11} aria-hidden />
      <span>Copy fork command</span>
      {copied && <span className="text-status-green">copied</span>}
    </button>
  )
}
