import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { usePageContext } from '@/components/pages/PageContext'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { CountBarList } from '@/components/ui/CountBarList'
import { EmptyState } from '@/components/ui/Skeleton'
import {
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { toolUseBlocksOf } from '@/lib/conversation-blocks'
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
 * Tally every distinct tool name across all `tool_use` blocks in the
 * session's events. Mirrors the reference dashboard's "Tool Usage" card —
 * the operator scans this to answer "what kind of work was this?" in
 * <2s without reading a single message.
 */
function aggregateTools(events: readonly SessionEvent[]): ToolRow[] {
  const counts = new Map<string, number>()
  for (const block of toolUseBlocksOf(events)) {
    const name = block.name
    if (typeof name !== 'string' || name.length === 0) continue
    counts.set(name, (counts.get(name) ?? 0) + 1)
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
  const totalCalls = rows.reduce((sum, row) => sum + row.count, 0)

  return (
    <>
      <CountBarList
        summary={
          <>
            {rows.length} tool{rows.length === 1 ? '' : 's'} ·{' '}
            {totalCalls.toLocaleString()} call{totalCalls === 1 ? '' : 's'}
          </>
        }
        rows={visible.map((row) => ({
          key: row.name,
          title: row.name,
          label: row.label,
          count: row.count,
        }))}
      />
      {overflow > 0 && (
        <p className="mt-3 font-mono text-muted-foreground/70 text-xs italic">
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
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped: sessionId comes from the page's PageProvider (#338), not a
  // prop, so the registry places this card by id alone.
  const sessionId = usePageContext().sessionId ?? ''
  const query = useSessionConversation(sessionId, SESSION_CONVERSATION_LIMIT)

  return (
    <MagpieCard
      id={id}
      title="Tools"
      defaultColSpan={6}
      defaultRowSpan={6}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="tools">
        {(loaded: ConversationEventsData): React.ReactElement => (
          <ToolsCardBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
