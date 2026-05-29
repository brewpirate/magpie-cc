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
  useSessionTimeline,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'

/**
 * Matches the `<command-name>…</command-name>` markers Claude Code injects into
 * user content when a slash command runs; global so every command in a message
 * is captured, not just the first.
 */
const COMMAND_NAME_PATTERN = /<command-name>([^<]+)<\/command-name>/gu

/**
 * One row of the skills list: a skill or slash-command the session invoked,
 * how it was detected, and how often / when it was first seen.
 */
interface SkillRow {
  slug: string
  label: string
  /** Source bucket: 'tool' = `Skill` tool_use, 'command' = slash-command in user content. */
  source: 'tool' | 'command'
  count: number
  firstSeenMs: number
}

/**
 * The skill-marker shape returned by useSessionTimeline. Only the two fields
 * the aggregator reads are typed here; the rest of the timeline response is
 * ignored at this site.
 */
interface SkillMarker {
  skill_name: string | null
  timestamp_ms: number
}

/**
 * Extract every `<command-name>...</command-name>` chunk out of an event's
 * content. Slash-command invocations land here as user text rather than
 * tool_use blocks, so the server's `Skill`-tool marker stream misses them
 * entirely — we walk the conversation directly to backfill.
 */
function extractCommandsFromContent(content: unknown): string[] {
  const out: string[] = []
  const collect = (text: string): void => {
    for (const match of text.matchAll(COMMAND_NAME_PATTERN)) {
      out.push(match[1])
    }
  }
  if (typeof content === 'string') {
    collect(content)
    return out
  }
  if (Array.isArray(content)) {
    for (const block of content) {
      if (
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: unknown }).type === 'text'
      ) {
        const text = (block as { text?: unknown }).text
        if (typeof text === 'string') collect(text)
      }
    }
  }
  return out
}

/**
 * A "skill invocation" here is the union of:
 *   - server-tracked `Skill` tool_use calls (timeline endpoint)
 *   - `/plugin:command` slash commands seen in user messages
 *   - bare `/command` slash commands seen in user messages (built-ins; shown
 *     because the operator typed them and wants to see when)
 *
 * The `source` field distinguishes the two in the UI so a plugin-provided
 * skill doesn't get confused with a built-in `/compact`.
 */
function aggregate(opts: {
  markers: readonly SkillMarker[]
  events: readonly SessionEvent[]
}): SkillRow[] {
  const buckets = new Map<string, SkillRow>()

  const record = (
    slug: string,
    label: string,
    source: 'tool' | 'command',
    tsMs: number,
  ): void => {
    const key = `${source}:${slug}`
    const existing = buckets.get(key)
    if (existing) {
      existing.count += 1
      if (tsMs < existing.firstSeenMs) existing.firstSeenMs = tsMs
    } else {
      buckets.set(key, {
        slug,
        label,
        source,
        count: 1,
        firstSeenMs: tsMs,
      })
    }
  }

  for (const marker of opts.markers) {
    const slug = marker.skill_name ?? 'unknown'
    record(slug, slug, 'tool', marker.timestamp_ms)
  }

  for (const event of opts.events) {
    const tsMs =
      event.ts_ms ?? (event.timestamp ? new Date(event.timestamp).getTime() : 0)
    if (tsMs === 0) continue
    const commands = extractCommandsFromContent(event.message?.content)
    for (const raw of commands) {
      // Slash commands arrive verbatim ("/frontend-design:frontend-design",
      // "/compact"). Strip the leading slash for the visual label.
      const label = raw.startsWith('/') ? raw.slice(1) : raw
      record(label, label, 'command', tsMs)
    }
  }

  return [...buckets.values()].sort(
    (first, second) => second.count - first.count,
  )
}

/** Conversation response shape narrowed to the events the body needs. */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Body of the loaded card: ranked per-skill bars (tool vs. slash command). */
function SkillsCardBody({ rows }: { rows: SkillRow[] }): React.ReactElement {
  if (rows.length === 0) {
    return <EmptyState message="No skills invoked." />
  }
  const maxCount = rows[0]?.count ?? 0
  const totalCalls = rows.reduce((sum, row) => sum + row.count, 0)
  return (
    <>
      <div className="font-mono text-muted-foreground text-xs">
        {rows.length} skill{rows.length === 1 ? '' : 's'} · {totalCalls}{' '}
        invocations
      </div>
      <ul className="mt-3 space-y-2.5 font-mono text-xs">
        {rows.map((row) => {
          const widthPct = Math.max(4, (row.count / maxCount) * 100)
          return (
            <li
              key={`${row.source}:${row.slug}`}
              title={`${row.count} invocation${row.count === 1 ? '' : 's'} · ${row.source === 'command' ? 'slash command' : 'Skill tool'}`}
            >
              <div className="flex min-w-0 items-baseline gap-1.5">
                <span
                  className={`shrink-0 font-mono text-[10px] uppercase ${
                    row.source === 'command'
                      ? 'text-status-amber/80'
                      : 'text-status-cyan/80'
                  }`}
                  aria-hidden
                >
                  {row.source === 'command' ? '/' : '⚙'}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {row.label}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {row.count}
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full ${
                    row.source === 'command'
                      ? 'bg-status-amber/70'
                      : 'bg-status-cyan/70'
                  }`}
                  style={{ width: `${widthPct}%` }}
                  aria-hidden
                />
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/**
 * Skills invoked during the session — union of `Skill` tool_use calls
 * (from the timeline endpoint) and slash commands typed into user
 * messages (extracted from the conversation events). Horizontal-bar
 * histogram, counts per skill, sorted desc.
 *
 * Self-fetching — owns both `useSessionConversation` (for the events
 * that carry slash-command markers) and `useSessionTimeline` (for the
 * lighter-weight skill_markers stream). MagpieQueryCard gates on the
 * conversation query (the bigger dataset); skill_markers are merged in
 * inline and default to an empty array if still loading.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function SkillsCard(
  props: { id: string; sessionId: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, sessionId, ...gridProps } = props
  const conversationQuery = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: timelineData } = useSessionTimeline(sessionId)
  const markers = timelineData?.skill_markers ?? []

  return (
    <MagpieCard id={id} title="Skills" defaultColSpan={2} {...gridProps}>
      <MagpieQueryCard
        query={conversationQuery}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="skills" />
        )}
      >
        {(loaded: ConversationEventsData): React.ReactElement => (
          <SkillsCardBody
            rows={aggregate({ markers, events: loaded.events })}
          />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
