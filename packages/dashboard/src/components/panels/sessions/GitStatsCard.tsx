import { GitBranch, GitCommit, GitMerge, Upload } from 'lucide-react'
import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import {
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
  useSessionDetails,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { shortCwd } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'

/**
 * Tally of git and file-system activity for one session, accumulated from the
 * conversation's tool calls and rendered as the card's headline numbers.
 */
interface GitStats {
  commits: number
  pushes: number
  pulls: number
  merges: number
  /** Per-file Edit/MultiEdit op counts. Drives the top-files mini-list. */
  filesEdited: Map<string, number>
  /** Files first surfaced via Write — net-new to the repo. */
  filesWritten: Set<string>
  editOps: number
  writeOps: number
}

/**
 * Minimal shape of a `tool_use` content block — only the fields this card
 * reads (the tool name and its input bag) rather than the full Anthropic
 * message-block type.
 */
interface ToolUseBlock {
  type: 'tool_use'
  name?: string
  input?: Record<string, unknown>
}

/**
 * Narrows an unknown content block to a {@link ToolUseBlock} so the aggregation
 * loop can safely read `name`/`input` off blocks that arrive untyped from the
 * raw conversation JSON.
 */
function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

/**
 * Walks the conversation's tool_use blocks and tallies the git/file
 * activity that happened during this session. Bash commands are matched on
 * leading-token heuristics — `git commit -m …` counts; piped or quoted
 * mentions of "git commit" inside a larger script don't. File counts go
 * through `Set` so the same file edited five times in a row still surfaces
 * as one touched file alongside the higher op count.
 */
function aggregateGit(events: readonly SessionEvent[]): GitStats {
  const stats: GitStats = {
    commits: 0,
    pushes: 0,
    pulls: 0,
    merges: 0,
    filesEdited: new Map(),
    filesWritten: new Set(),
    editOps: 0,
    writeOps: 0,
  }

  const commitPattern = /^\s*git\s+commit\b/u
  const pushPattern = /^\s*git\s+push\b/u
  const pullPattern = /^\s*git\s+pull\b/u
  const mergePattern = /^\s*git\s+merge\b/u

  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      const name = block.name
      const input = block.input ?? {}

      if (name === 'Bash') {
        const command = typeof input.command === 'string' ? input.command : ''
        // A single Bash invocation can chain commits with &&; count each
        // leading-position match so a HEREDOC chain like
        // `git add … && git commit -m …` still scores one commit.
        for (const segment of command.split(/&&|;|\n/u)) {
          if (commitPattern.test(segment)) stats.commits++
          if (pushPattern.test(segment)) stats.pushes++
          if (pullPattern.test(segment)) stats.pulls++
          if (mergePattern.test(segment)) stats.merges++
        }
      } else if (name === 'Edit' || name === 'MultiEdit') {
        stats.editOps++
        const path =
          typeof input.file_path === 'string' ? input.file_path : null
        if (path != null) {
          stats.filesEdited.set(path, (stats.filesEdited.get(path) ?? 0) + 1)
        }
      } else if (name === 'Write') {
        stats.writeOps++
        const path =
          typeof input.file_path === 'string' ? input.file_path : null
        if (path != null) {
          stats.filesWritten.add(path)
          // Count a Write as an "edit op" against the file too, so the
          // top-files list reflects total touches — a new file edited 3
          // times after creation ranks above one edited once.
          stats.filesEdited.set(path, (stats.filesEdited.get(path) ?? 0) + 1)
        }
      }
    }
  }

  return stats
}

/** How many of the most-touched files the card lists before truncating. */
const TOP_FILES_LIMIT = 5

/**
 * Returns the final path segment so the top-files list shows `GitStatsCard.tsx`
 * rather than the full absolute path; the full path stays in the row's title
 * attribute for hover.
 */
function basename(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? path : path.slice(slash + 1)
}

/**
 * Border/background/text class triplets per chip tone, so commit chips read
 * green, push chips cyan, and the rest stay neutral without inline ternaries
 * at each call site.
 */
const REPO_CHIP_TONE: Record<'green' | 'cyan' | 'neutral', string> = {
  green: 'border-status-green/40 bg-status-green/10 text-status-green',
  cyan: 'border-status-cyan/40 bg-status-cyan/10 text-status-cyan',
  neutral: 'border-border bg-muted text-muted-foreground',
}

/** Props for {@link RepoChip}. */
interface RepoChipProps {
  icon: React.ComponentType<{ size?: number; className?: string }>
  label: string
  count: number
  tone: 'green' | 'cyan' | 'neutral'
}

/**
 * Renders a single pill summarising one kind of repo action (commit / push /
 * pull / merge) with its icon, count, and tone. Pulled out so the card body
 * stays a flat list of chips rather than repeating the markup four times.
 */
function RepoChip({
  icon: Icon,
  label,
  count,
  tone,
}: RepoChipProps): React.ReactElement {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${REPO_CHIP_TONE[tone]}`}
    >
      <Icon size={11} aria-hidden />
      <span className="tabular-nums">{count}</span>
      <span>
        {label}
        {count === 1 ? '' : 's'}
      </span>
    </span>
  )
}

/** Conversation response shape narrowed to the events the body needs. */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Body of the loaded card: edits headline + commit/push/pull chips + top files. */
function GitStatsBody({
  data,
}: {
  data: ConversationEventsData
}): React.ReactElement {
  const stats = aggregateGit(data.events)
  const filesTouchedSet = new Set<string>()
  for (const path of stats.filesEdited.keys()) filesTouchedSet.add(path)
  for (const path of stats.filesWritten) filesTouchedSet.add(path)
  const filesTouched = filesTouchedSet.size

  const topFiles: Array<{ path: string; count: number; isNew: boolean }> = []
  for (const [path, count] of stats.filesEdited) {
    topFiles.push({ path, count, isNew: stats.filesWritten.has(path) })
  }
  topFiles.sort(
    (first, second) =>
      second.count - first.count || first.path.localeCompare(second.path),
  )
  const visibleFiles = topFiles.slice(0, TOP_FILES_LIMIT)
  const maxFileCount = visibleFiles[0]?.count ?? 0

  const repoActions = stats.commits + stats.pushes + stats.pulls + stats.merges
  const fileActivity = stats.editOps + stats.writeOps
  const hasAnyActivity = repoActions + fileActivity > 0

  if (!hasAnyActivity) {
    return <EmptyState message="No git or file activity recorded." />
  }

  return (
    <>
      {fileActivity > 0 && (
        <div className="space-y-1">
          <div className="font-semibold text-2xl text-foreground tabular-nums">
            {stats.editOps.toLocaleString()}
            <span className="ml-1.5 font-mono font-normal text-muted-foreground text-xs">
              edits
            </span>
          </div>
          <p className="font-mono text-muted-foreground text-xs">
            across{' '}
            <span className="text-foreground tabular-nums">
              {filesTouched.toLocaleString()}
            </span>{' '}
            {filesTouched === 1 ? 'file' : 'files'}
            {stats.filesWritten.size > 0 && (
              <>
                {' · '}
                <span className="text-status-cyan tabular-nums">
                  {stats.filesWritten.size}
                </span>{' '}
                new
              </>
            )}
          </p>
        </div>
      )}

      {repoActions > 0 && (
        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 font-mono text-xs">
          {stats.commits > 0 && (
            <RepoChip
              icon={GitCommit}
              label="commit"
              count={stats.commits}
              tone="green"
            />
          )}
          {stats.pushes > 0 && (
            <RepoChip
              icon={Upload}
              label="push"
              count={stats.pushes}
              tone="cyan"
            />
          )}
          {stats.pulls > 0 && (
            <RepoChip
              icon={GitMerge}
              label="pull"
              count={stats.pulls}
              tone="neutral"
            />
          )}
          {stats.merges > 0 && (
            <RepoChip
              icon={GitMerge}
              label="merge"
              count={stats.merges}
              tone="neutral"
            />
          )}
        </div>
      )}

      {repoActions === 0 && fileActivity > 0 && (
        <p className="mt-3 font-mono text-[11px] text-muted-foreground/70 italic">
          no commits yet
        </p>
      )}

      {visibleFiles.length > 0 && (
        <div className="mt-4 border-border border-t pt-3">
          <p className="mb-2 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
            Top files
          </p>
          <ul className="space-y-1.5 font-mono text-[11px]">
            {visibleFiles.map((row) => (
              <li
                key={row.path}
                title={shortCwd(row.path)}
                className="space-y-1"
              >
                <div className="flex min-w-0 items-baseline gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {basename(row.path)}
                  </span>
                  {row.isNew && (
                    <span className="shrink-0 rounded-full bg-status-cyan/10 px-1.5 py-0 text-[9px] text-status-cyan uppercase tracking-wider">
                      new
                    </span>
                  )}
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {row.count}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${
                      row.isNew ? 'bg-status-cyan/60' : 'bg-muted-foreground/40'
                    }`}
                    style={{
                      width: `${Math.max(8, (row.count / maxFileCount) * 100)}%`,
                    }}
                    aria-hidden
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

/**
 * Git / file-system activity for the session, derived from Bash + Edit +
 * Write tool calls. Sits alongside the agent / skill / task cards so the
 * operator can see "what did this session actually *change* in the repo"
 * without scrolling the event log. Counts are conservative — a commit
 * inside a heredoc body or quoted string would be missed.
 *
 * Self-fetching — owns both `useSessionConversation` (for the events)
 * and `useSessionDetails` (for the active branch displayed in the
 * actions slot). Both calls dedupe via TanStack's query cache.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function GitStatsCard(
  props: { id: string; sessionId: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, sessionId, ...gridProps } = props
  const conversationQuery = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: detailEnvelope } = useSessionDetails(sessionId)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const branch = detailParsed.success
    ? (detailParsed.data.session.git_branch ?? null)
    : null

  const actions =
    branch != null ? (
      <div className="flex items-center gap-1.5 font-mono text-xs">
        <GitBranch size={12} className="text-muted-foreground/60" aria-hidden />
        <span className="truncate text-primary">{branch}</span>
      </div>
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Git activity"
      actions={actions}
      defaultColSpan={1}
      {...gridProps}
    >
      <MagpieQueryCard
        query={conversationQuery}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="git activity" />
        )}
      >
        {(loaded: ConversationEventsData): React.ReactElement => (
          <GitStatsBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
