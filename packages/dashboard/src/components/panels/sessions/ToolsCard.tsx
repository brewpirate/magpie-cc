import type React from 'react'
import { useMemo } from 'react'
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

/** Props for the per-session tools card — aggregates tool-call counts + latency from the conversation events. */
export interface ToolsCardProps {
  events: readonly SessionEvent[]
}

/**
 * Per-tool invocation histogram. Top {@link TOOLS_DISPLAY_LIMIT} tools by
 * count; longer tails scroll inside the card so a 30-tool session doesn't
 * push the rest of the page down. Bar widths are proportional to the
 * highest-count tool so the visual ranking matches the numeric one.
 */
export function ToolsCard({ events }: ToolsCardProps): React.ReactElement {
  const rows = useMemo(() => aggregateTools(events), [events])
  const visible = rows.slice(0, TOOLS_DISPLAY_LIMIT)
  const overflow = rows.length - visible.length
  const maxCount = visible[0]?.count ?? 0
  const totalCalls = rows.reduce((sum, row) => sum + row.count, 0)

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <CardKicker>Tools</CardKicker>
      {rows.length === 0 ? (
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No tools invoked.
        </p>
      ) : (
        <>
          <div className="mt-3 font-mono text-muted-foreground text-xs">
            {rows.length} tool{rows.length === 1 ? '' : 's'} ·{' '}
            {totalCalls.toLocaleString()} call
            {totalCalls === 1 ? '' : 's'}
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
      )}
    </div>
  )
}

/**
 * Small uppercase section label used as the card's heading kicker, kept local
 * so the tools card matches the typography of the other session cards.
 */
function CardKicker({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}
