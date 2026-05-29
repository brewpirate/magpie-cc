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
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { shortenToolName } from '@/lib/format'

/** How many tools the card lists before truncating the long tail. */
const TOOLS_DISPLAY_LIMIT = 15

/** One row of the tool-usage list: the raw tool name, a display label, and how often it ran. */
interface ToolRow {
  name: string
  label: string
  count: number
}

/**
 * Minimal shape of a `tool_use` content block — only the tool name is needed
 * to tally usage, so the rest of the Anthropic block type is omitted.
 */
interface ToolUseBlock {
  type: 'tool_use'
  name?: string
}

/**
 * Narrows an untyped conversation content block to a {@link ToolUseBlock} so
 * the tally loop can safely read its `name`.
 */
function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

/**
 * Tally every distinct tool name across all `tool_use` blocks in the
 * session's events. Mirrors the reference dashboard's "Tool Usage" card —
 * the operator scans this to answer "what kind of work was this?" in
 * <2s without reading a single message.
 */
function aggregateTools(events: readonly SessionEvent[]): ToolRow[] {
  const counts = new Map<string, number>()
  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      const name = block.name
      if (typeof name !== 'string' || name.length === 0) continue
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({
      name,
      label: shortenToolName(name),
      count,
    }))
    .sort(
      (first, second) =>
        second.count - first.count || first.name.localeCompare(second.name),
    )
}

/**
 * The conversation-events response shape useSessionConversation returns —
 * narrowed to the fields the body sub-component needs. Used as the
 * MagpieQueryCard render-prop's data type so the body stays
 * data-shape-typed rather than `unknown`.
 */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Body of the loaded card: ranked per-tool bars + overflow tail. */
function ToolsCardBody({
  data,
}: {
  data: ConversationEventsData
}): React.ReactElement {
  const rows = aggregateTools(data.events)
  if (rows.length === 0) {
    return <EmptyState message="No tools invoked." />
  }
  const visible = rows.slice(0, TOOLS_DISPLAY_LIMIT)
  const overflow = rows.length - visible.length
  const maxCount = visible[0]?.count ?? 0
  const totalCalls = rows.reduce((sum, row) => sum + row.count, 0)

  return (
    <>
      <div className="font-mono text-muted-foreground text-xs">
        {rows.length} tool{rows.length === 1 ? '' : 's'} ·{' '}
        {totalCalls.toLocaleString()} call{totalCalls === 1 ? '' : 's'}
      </div>
      <ul className="mt-3 space-y-2.5 font-mono text-xs">
        {visible.map((row) => {
          const widthPct = Math.max(4, (row.count / maxCount) * 100)
          return (
            <li key={row.name} title={row.name}>
              <div className="flex min-w-0 items-baseline gap-1.5">
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {row.label}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {row.count}
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary/70"
                  style={{ width: `${widthPct}%` }}
                  aria-hidden
                />
              </div>
            </li>
          )
        })}
      </ul>
      {overflow > 0 && (
        <p className="mt-3 font-mono text-[11px] text-muted-foreground/70 italic">
          +{overflow} more tool{overflow === 1 ? '' : 's'} (less frequent)
        </p>
      )}
    </>
  )
}

/**
 * Per-session tools card: top {@link TOOLS_DISPLAY_LIMIT} tools by
 * invocation count, with bars proportional to the busiest tool.
 *
 * Self-fetching — owns its `useSessionConversation` call so the
 * panel can sit inside a {@link MagpieCardGrid} without the route
 * having to thread `events` props down. The route's `useSessionConversation`
 * call still exists for the page header / outer lifecycle; TanStack
 * Query dedupes both calls into one network round-trip.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function ToolsCard(
  props: { id: string; sessionId: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, sessionId, ...gridProps } = props
  const query = useSessionConversation(sessionId, SESSION_CONVERSATION_LIMIT)

  return (
    <MagpieCard id={id} title="Tools" defaultColSpan={2} {...gridProps}>
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="tools" />
        )}
      >
        {(loaded: ConversationEventsData): React.ReactElement => (
          <ToolsCardBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
