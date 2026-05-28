import { useWindowVirtualizer } from '@tanstack/react-virtual'
import type React from 'react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { SessionEvent } from '@/lib/api'
import { fmtTokens, relTime } from '@/lib/format'

/**
 * Distance from the bottom of the scroll container, in pixels, within which
 * the pane is considered "at the bottom" and keeps auto-following new events.
 * Past this threshold the user is reading history and the follow is paused.
 */
const NEAR_BOTTOM_PX = 120

/**
 * Token-cost percentiles across the visible events. Drives the per-card
 * {@link UsageBadge} ring colour so the expensive turns stand out at a
 * glance. Computed once per `events` reference; cached so a fresh array
 * with the same percentile triple doesn't trigger downstream rerenders.
 */
export function computeTokenTiers(events: readonly SessionEvent[]): {
  p50: number
  p75: number
  p95: number
} {
  const costs: number[] = []
  for (const event of events) {
    const usage = event.message?.usage
    if (!usage) continue
    // Approximate "billable" cost — input + output + cache_create. cache_read
    // is 10% in pricing so we don't include it here.
    const cost =
      (usage.input_tokens ?? 0) +
      (usage.output_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0)
    if (cost > 0) costs.push(cost)
  }
  if (costs.length === 0) return { p50: 0, p75: 0, p95: 0 }
  costs.sort((first, second) => first - second)
  const pick = (quantile: number): number =>
    costs[Math.min(costs.length - 1, Math.floor(costs.length * quantile))]
  return { p50: pick(0.5), p75: pick(0.75), p95: pick(0.95) }
}

/**
 * Props for {@link ConversationPane} — the full ordered event stream for one
 * session, rendered as a virtualised, auto-following list.
 */
interface ConversationPaneProps {
  events: readonly SessionEvent[]
}

/**
 * Virtualised list of session events. Auto-follows the bottom while the user
 * is near it (new SSE events scroll into view); shows a "↓ N new events" pill
 * when the user has scrolled up to read older turns. Both behaviours are
 * unchanged from the original in-file component — only the location moved.
 */
export function ConversationPane({
  events,
}: ConversationPaneProps): React.ReactElement {
  const tiersRef = useRef({ p50: 0, p75: 0, p95: 0 })
  const tiers = useMemo(() => {
    const fresh = computeTokenTiers(events)
    const previousTiers = tiersRef.current
    if (
      fresh.p50 === previousTiers.p50 &&
      fresh.p75 === previousTiers.p75 &&
      fresh.p95 === previousTiers.p95
    ) {
      return previousTiers
    }
    tiersRef.current = fresh
    return fresh
  }, [events])
  const containerRef = useRef<HTMLDivElement | null>(null)

  const virtualizer = useWindowVirtualizer({
    count: events.length,
    estimateSize: () => 100,
    // Lower overscan now that MarkdownText is itself viewport-gated; cards in
    // overscan render only their plain-text fallback, so we can afford fewer.
    overscan: 3,
    scrollMargin: containerRef.current?.offsetTop ?? 0,
  })

  // ─── Auto-follow on new events ─────────────────────────────────────────
  // Pattern: if user is "near the bottom" when a new event lands, scroll to
  // keep them following. If they've scrolled up to read, accumulate an unseen
  // counter that surfaces as a click-to-jump pill.
  const isAtBottomRef = useRef(true)
  const prevLenRef = useRef(events.length)
  const [unseenCount, setUnseenCount] = useState(0)

  useEffect(() => {
    function onScroll(): void {
      const remaining =
        document.documentElement.scrollHeight -
        (window.scrollY + window.innerHeight)
      const atBottom = remaining < NEAR_BOTTOM_PX
      isAtBottomRef.current = atBottom
      if (atBottom && unseenCount > 0) setUnseenCount(0)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return (): void => window.removeEventListener('scroll', onScroll)
  }, [unseenCount])

  useEffect(() => {
    const previousLength = prevLenRef.current
    const next = events.length
    if (next > previousLength && previousLength > 0) {
      const delta = next - previousLength
      if (isAtBottomRef.current) {
        requestAnimationFrame(() => {
          virtualizer.scrollToIndex(events.length - 1, {
            align: 'end',
            behavior: 'smooth',
          })
        })
      } else {
        setUnseenCount((current) => current + delta)
      }
    }
    prevLenRef.current = next
  }, [events.length, virtualizer])

  function scrollToBottom(): void {
    virtualizer.scrollToIndex(events.length - 1, {
      align: 'end',
      behavior: 'smooth',
    })
    setUnseenCount(0)
  }

  const items = virtualizer.getVirtualItems()

  return (
    <>
      <div
        ref={containerRef}
        className="relative mt-4"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((virtualItem) => {
          const event = events[virtualItem.index]
          return (
            <div
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${virtualItem.start - virtualizer.options.scrollMargin}px)`,
                paddingBottom: 12,
              }}
            >
              <EventCard event={event} tiers={tiers} />
            </div>
          )
        })}
      </div>
      {unseenCount > 0 && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="fixed right-6 bottom-6 z-30 flex items-center gap-2 rounded-full bg-primary/90 px-3 py-2 font-mono text-white text-xs shadow-lg transition-colors hover:bg-primary"
          title="Scroll to latest events"
        >
          <span>
            ↓ {unseenCount} new {unseenCount === 1 ? 'event' : 'events'}
          </span>
        </button>
      )}
    </>
  )
}

/**
 * Card border/background classes keyed by conversation role, so user,
 * assistant, and system turns are visually distinguishable at a glance. Any
 * role not listed falls back to the assistant styling.
 */
const ROLE_STYLES: Record<string, string> = {
  user: 'border-primary/30 bg-primary/5',
  assistant: 'border-border bg-card',
  system: 'border-muted-foreground/20 bg-muted text-muted-foreground',
}

/**
 * Event `type` values that are environmental side-channel notes (file
 * snapshots, queue ops, permission-mode notices, etc.) rather than parts of
 * the user/assistant conversation. Skipped by export tools and Timeline
 * classification; rendered as faint chrome rows in the firehose.
 */
export const SIDE_CHANNEL_EVENT_TYPES: ReadonlySet<string> = new Set([
  'attachment',
  'custom-title',
  'last-prompt',
  'permission-mode',
  'pr-link',
  'queue-operation',
  'file-history-snapshot',
])

/** Props for {@link EventCard}. `tiers` carries the p50/p75/p95 latency thresholds so each card can color its duration relative to the session's distribution. */
export interface EventCardProps {
  event: SessionEvent
  tiers: { p50: number; p75: number; p95: number }
}

/** Memoized card rendering one event in the conversation pane — text turn, tool call, tool result, etc. Memo-keyed by event identity so scrolling a long session doesn't re-render unchanged cards. */
export const EventCard = memo(function EventCard({
  event,
  tiers,
}: EventCardProps) {
  if (SIDE_CHANNEL_EVENT_TYPES.has(event.type)) {
    return (
      <div className="px-3 py-1.5 font-mono text-[11px] text-muted-foreground/70 italic">
        · {event.type} · {event.timestamp ? relTime(event.timestamp) : ''}
      </div>
    )
  }

  /**
   * Fall back to the raw event `type` when there's no message role, so
   * non-message events still get a label rather than rendering blank.
   */
  const role = event.message?.role ?? event.type
  /**
   * Role-specific card chrome; defaults to the assistant styling for any role
   * not present in {@link ROLE_STYLES}.
   */
  const containerClass = ROLE_STYLES[role] ?? 'border-border bg-card'
  /** Present only on assistant turns; gates whether the usage badge renders. */
  const usage = event.message?.usage

  return (
    <div className={`rounded-lg border p-3 ${containerClass}`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <div className="font-mono text-[11px] text-muted-foreground uppercase tracking-widest">
          {role}
        </div>
        <div className="flex items-center gap-3 font-mono text-muted-foreground text-xs">
          {usage && <UsageBadge usage={usage} tiers={tiers} />}
          <span title={event.timestamp ?? undefined}>
            {event.timestamp
              ? new Date(event.timestamp).toLocaleTimeString()
              : '—'}
          </span>
        </div>
      </div>
      <ContentBlocks content={event.message?.content} />
    </div>
  )
})

/**
 * Props for {@link UsageBadge}. `tiers` are the session-wide p50/p75/p95 token
 * thresholds the badge compares against to decide its colour, passed down so
 * every card shares one distribution rather than recomputing it.
 */
interface UsageBadgeProps {
  usage: NonNullable<SessionEvent['message']>['usage']
  tiers: { p50: number; p75: number; p95: number }
}

/**
 * Renders the per-turn token-usage badge (input↑ / output↓ / cache↻). Colours
 * the badge by where this turn's billable cost falls in the session's
 * distribution (`tiers`), so the expensive turns (≥ p95) flag red and the cheap
 * ones recede — letting a reviewer spot cost spikes while scrolling.
 */
function UsageBadge({
  usage,
  tiers,
}: UsageBadgeProps): React.ReactElement | null {
  if (!usage) return null
  const inputTokens = usage.input_tokens ?? 0
  const outputTokens = usage.output_tokens ?? 0
  const cacheRead = usage.cache_read_input_tokens ?? 0
  const cacheCreate = usage.cache_creation_input_tokens ?? 0

  const cost = inputTokens + outputTokens + cacheCreate
  let ringClass = ''
  let ringTitle = ''
  if (tiers.p95 > 0 && cost >= tiers.p95) {
    ringClass = 'border border-status-red/60 bg-status-red/10'
    ringTitle = '≥ p95 of this session — expensive turn'
  } else if (tiers.p75 > 0 && cost >= tiers.p75) {
    ringClass = 'border border-status-amber/50 bg-status-amber/10'
    ringTitle = '≥ p75 of this session'
  } else if (tiers.p50 > 0 && cost >= tiers.p50) {
    ringClass = 'border border-border bg-muted'
    ringTitle = '≥ median'
  } else {
    ringClass = 'border border-transparent text-muted-foreground/70'
    ringTitle = 'below median'
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-xs ${ringClass}`}
      title={ringTitle}
    >
      <span>{fmtTokens(inputTokens)}↑</span>
      <span>{fmtTokens(outputTokens)}↓</span>
      {cacheRead > 0 && (
        <span className="text-status-cyan">{fmtTokens(cacheRead)}↻</span>
      )}
    </span>
  )
}

/**
 * Returns `{ ref, visible }` where `visible` flips true the first time the
 * element enters (or comes within `rootMargin` of) the viewport. Once true
 * it stays true — used to gate expensive child work behind "the user is
 * about to see this".
 */
function useNearViewport(rootMargin = '200px'): {
  ref: (element: HTMLElement | null) => void
  visible: boolean
} {
  const [visible, setVisible] = useState(false)
  const elementRef = useRef<HTMLElement | null>(null)
  const observerRef = useRef<IntersectionObserver | null>(null)

  const ref = (element: HTMLElement | null): void => {
    if (elementRef.current === element) return
    if (observerRef.current) {
      observerRef.current.disconnect()
      observerRef.current = null
    }
    elementRef.current = element
    if (!element || visible) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          // Each card's setVisible runs in its own macrotask. Without the
          // setTimeout, multiple IO callbacks firing in one tick batch their
          // state updates into a single React commit, and N markdown parses
          // run back-to-back as one long task (1s+ in worst-case scrolls).
          // setTimeout(0) guarantees a yield to the browser between commits.
          observer.disconnect()
          observerRef.current = null
          setTimeout(() => setVisible(true), 0)
        }
      },
      { rootMargin },
    )
    observer.observe(element)
    observerRef.current = observer
  }

  return { ref, visible }
}

/**
 * Renders a markdown string as a conversation card body. Two behaviours make
 * long sessions affordable: it's memoized so unchanged text never re-parses,
 * and it defers the markdown parse behind an intersection-observer gate
 * (rendering plain text until the card is near the viewport) so scrolling
 * doesn't run hundreds of parses at once. Content is trusted (read from local
 * JSONLs) so it is intentionally not sanitized.
 */
const MarkdownText = memo(function MarkdownText({
  children,
}: {
  children: string
}) {
  // Localhost-only dashboard with trusted content (read from your own JSONLs),
  // so we don't sanitize. If we ever expose this remotely, add rehype-sanitize.
  //
  // Lazy-render gate: until this card's wrapper enters viewport (with 200px
  // rootMargin pre-render buffer), render plain text instead of running the
  // markdown parser. Approximates the rendered card height so virtualizer
  // measurement stays accurate. Once visible, swap to full markdown and stay —
  // no re-flip on scroll-away.
  const { ref: visibilityRef, visible } = useNearViewport('200px')

  if (!visible) {
    return (
      <div
        ref={visibilityRef}
        className="whitespace-pre-wrap text-foreground text-sm leading-relaxed"
      >
        {children}
      </div>
    )
  }

  return (
    <div
      ref={visibilityRef}
      className="text-foreground text-sm leading-relaxed"
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }: { children?: React.ReactNode }) => (
            <p className="my-1.5">{children}</p>
          ),
          h1: ({ children }: { children?: React.ReactNode }) => (
            <h1 className="mt-3 mb-1.5 font-semibold text-base text-foreground">
              {children}
            </h1>
          ),
          h2: ({ children }: { children?: React.ReactNode }) => (
            <h2 className="mt-3 mb-1.5 font-semibold text-foreground text-sm">
              {children}
            </h2>
          ),
          h3: ({ children }: { children?: React.ReactNode }) => (
            <h3 className="mt-2 mb-1 font-semibold text-muted-foreground text-sm">
              {children}
            </h3>
          ),
          ul: ({ children }: { children?: React.ReactNode }) => (
            <ul className="my-1 ml-5 list-disc space-y-0.5">{children}</ul>
          ),
          ol: ({ children }: { children?: React.ReactNode }) => (
            <ol className="my-1 ml-5 list-decimal space-y-0.5">{children}</ol>
          ),
          li: ({ children }: { children?: React.ReactNode }) => (
            <li className="text-foreground">{children}</li>
          ),
          a: ({
            children,
            href,
          }: {
            children?: React.ReactNode
            href?: string
          }) => (
            <a
              href={href}
              className="text-primary hover:underline"
              target="_blank"
              rel="noreferrer"
            >
              {children}
            </a>
          ),
          strong: ({ children }: { children?: React.ReactNode }) => (
            <strong className="font-semibold text-foreground">
              {children}
            </strong>
          ),
          em: ({ children }: { children?: React.ReactNode }) => (
            <em className="text-muted-foreground italic">{children}</em>
          ),
          blockquote: ({ children }: { children?: React.ReactNode }) => (
            <blockquote className="my-2 border-border border-l-2 pl-3 text-muted-foreground italic">
              {children}
            </blockquote>
          ),
          code: ({
            className,
            children,
            ...rest
          }: {
            className?: string
            children?: React.ReactNode
          }) => {
            const isBlock =
              (rest as { node?: unknown }).node && /\n/.test(String(children))
            if (isBlock) {
              return (
                <code className={`block ${className ?? ''}`}>{children}</code>
              )
            }
            return (
              <code className="rounded bg-background/60 px-1 py-0.5 font-mono text-[0.85em] text-status-cyan">
                {children}
              </code>
            )
          },
          pre: ({ children }: { children?: React.ReactNode }) => (
            <pre className="my-2 overflow-x-auto rounded border border-border bg-background/60 p-3 font-mono text-muted-foreground text-xs">
              {children}
            </pre>
          ),
          hr: (): React.ReactElement => <hr className="my-3 border-border" />,
          table: ({ children }: { children?: React.ReactNode }) => (
            <div className="my-2 overflow-x-auto">
              <table className="border-collapse text-xs">{children}</table>
            </div>
          ),
          th: ({ children }: { children?: React.ReactNode }) => (
            <th className="border border-border px-2 py-1 text-left font-semibold text-muted-foreground">
              {children}
            </th>
          ),
          td: ({ children }: { children?: React.ReactNode }) => (
            <td className="border border-border px-2 py-1">{children}</td>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
})

/**
 * Props for {@link ContentBlocks}. `content` is `unknown` because an event's
 * message content arrives as untrusted JSON (string or block array) that this
 * component is responsible for discriminating at render time.
 */
interface ContentBlocksProps {
  content: unknown
}

/**
 * Renders an event's `message.content`, which is either a markdown string or
 * an array of typed blocks. Normalises both shapes into a stack of
 * {@link Block} renders, assigning a stable key per block so React can reuse
 * DOM across streaming updates.
 */
function ContentBlocks({
  content,
}: ContentBlocksProps): React.ReactElement | null {
  if (typeof content === 'string') {
    return <MarkdownText>{content}</MarkdownText>
  }
  if (!Array.isArray(content)) return null

  return (
    <div className="space-y-2">
      {content.map((block, index) => {
        const blockRecord = block as Record<string, unknown>
        const stableKey = `${(blockRecord.type as string) ?? 'block'}-${(blockRecord.id as string) ?? (blockRecord.tool_use_id as string) ?? index}`
        return <Block key={stableKey} block={blockRecord} />
      })}
    </div>
  )
}

/**
 * Renders one content block of an event by its `type` (text, thinking,
 * tool_use, tool_result, …). Memoized so re-rendering a card with an unchanged
 * block — common while a long session streams — doesn't re-parse its markdown.
 * The block is loosely-typed JSON, so each branch reads its fields defensively.
 */
const Block = memo(function Block({
  block,
}: {
  block: Record<string, unknown>
}) {
  const type = block.type as string | undefined

  if (type === 'text') {
    return <MarkdownText>{(block.text as string) ?? ''}</MarkdownText>
  }

  if (type === 'thinking') {
    const text = (block.thinking as string) ?? ''
    return (
      <details className="text-xs">
        <summary className="cursor-pointer font-mono text-muted-foreground hover:text-muted-foreground">
          ▸ thinking ({text.length.toLocaleString()} chars)
        </summary>
        <div className="mt-2 whitespace-pre-wrap border-border border-l pl-3 text-muted-foreground italic">
          {text}
        </div>
      </details>
    )
  }

  if (type === 'tool_use') {
    const name = block.name as string
    const input = block.input as Record<string, unknown> | undefined
    const inputPreview = input ? JSON.stringify(input).slice(0, 200) : ''
    return (
      <details className="rounded border border-border bg-background/50 text-xs">
        <summary className="cursor-pointer px-2 py-1 font-mono text-muted-foreground hover:text-foreground">
          🔧 {name}{' '}
          <span className="text-muted-foreground">
            {inputPreview}
            {inputPreview.length === 200 ? '…' : ''}
          </span>
        </summary>
        <pre className="overflow-x-auto px-2 py-2 text-muted-foreground">
          {JSON.stringify(input, null, 2)}
        </pre>
      </details>
    )
  }

  if (type === 'tool_result') {
    const content = block.content
    let previewStr: string
    if (typeof content === 'string') {
      previewStr = content
    } else if (Array.isArray(content)) {
      previewStr = content
        .map(
          (contentBlock) =>
            (contentBlock as { text?: string }).text ??
            JSON.stringify(contentBlock),
        )
        .join('\n')
    } else {
      previewStr = JSON.stringify(content)
    }
    const isError = block.is_error === true
    return (
      <details className="rounded border border-border bg-background/50 text-xs">
        <summary
          className={`cursor-pointer px-2 py-1 font-mono ${isError ? 'text-status-red' : 'text-muted-foreground'} hover:text-foreground`}
        >
          {isError ? '✗' : '↩'} tool_result{' '}
          <span className="text-muted-foreground">
            {previewStr.slice(0, 200)}
            {previewStr.length > 200 ? '…' : ''}
          </span>
        </summary>
        <pre className="overflow-x-auto whitespace-pre-wrap px-2 py-2 text-muted-foreground">
          {previewStr}
        </pre>
      </details>
    )
  }

  return (
    <div className="font-mono text-muted-foreground text-xs italic">
      [{type ?? 'unknown'} block]
    </div>
  )
})
