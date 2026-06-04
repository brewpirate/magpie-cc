import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowUpRight, ExternalLink, Plus, Search } from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useFieldNotesEntries, useFieldNotesEntry } from '@/hooks/useQueries'
import {
  api,
  type FieldNotesBlock,
  type FieldNotesEntry,
  type FieldNotesEntrySummary,
  type FieldNotesSessionLink,
} from '@/lib/api'
import { projectFolder, shortId } from '@/lib/format'
import { MOD_KEY } from '@/lib/platform'

export const Route = createFileRoute('/field-notes')({
  component: FieldNotesPage,
})

/**
 * Formats a YYYY-MM-DD date for the field-notes sidebar, collapsing today and
 * yesterday to friendly words and otherwise showing a short weekday/month/day
 * label (e.g. "Mon, Apr 30") so the list reads at a glance.
 */
function fmtRelDate(date: string): string {
  const today = new Date()
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (date === todayStr) return 'Today'
  const yest = new Date(today)
  yest.setDate(yest.getDate() - 1)
  const yStr = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`
  if (date === yStr) return 'Yesterday'
  // Format as "Mon, Apr 30"
  const [yr, mo, da] = date.split('-').map(Number) as [number, number, number]
  const dateObj = new Date(yr, mo - 1, da)
  return dateObj.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

/**
 * Renders the /field-notes screen: a two-pane work journal with a searchable date
 * list in the sidebar and the selected day's entry on the right. Auto-selects
 * the most recent entry and jumps to today when a Quick Capture save fires.
 */
function FieldNotesPage(): React.ReactElement {
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [openingEditor, setOpeningEditor] = useState(false)

  // The Quick Capture modal is owned by AppShell so it's reachable from any
  // page; listen for its `field-notes:saved` event so we can jump to today when the
  // user captures while looking at another date.
  useEffect(() => {
    const handler = (event: Event): void => {
      const customEvent = event as CustomEvent<{ date: string }>
      if (customEvent.detail?.date) setSelectedDate(customEvent.detail.date)
    }
    window.addEventListener('field-notes:saved', handler)
    return (): void => window.removeEventListener('field-notes:saved', handler)
  }, [])

  const {
    data: list,
    isLoading: listLoading,
    isError: listError,
    error: listErrorVal,
  } = useFieldNotesEntries()

  // Auto-select most recent on first load
  const entries = list?.entries ?? []
  const effectiveDate = selectedDate ?? entries[0]?.date ?? null

  const {
    data: entry,
    isLoading: entryLoading,
    isError: entryError,
    error: entryErrorVal,
  } = useFieldNotesEntry(effectiveDate)

  const filtered = useMemo<FieldNotesEntrySummary[]>(() => {
    if (!search.trim()) return entries
    const needle = search.trim().toLowerCase()
    return entries.filter(
      (fieldNotesEntry) =>
        fieldNotesEntry.date.includes(needle) ||
        fieldNotesEntry.preview.toLowerCase().includes(needle),
    )
  }, [entries, search])

  async function handleOpenInEditor(): Promise<void> {
    if (!effectiveDate) return
    setOpeningEditor(true)
    try {
      await api.fieldNotesOpenInEditor(effectiveDate)
    } catch (_err) {
    } finally {
      setOpeningEditor(false)
    }
  }

  function openCapture(): void {
    // Trigger AppShell's globally-mounted Quick Capture modal. AppShell owns
    // the keybinding and the modal state; we just emit the request.
    window.dispatchEvent(new CustomEvent('field-notes:open-capture'))
  }

  return (
    <div className="lg:grid-sidebar-280 grid grid-cols-1 gap-4">
      {/* Sidebar */}
      <aside className="flex min-h-half-viewport flex-col gap-3 rounded-xl border border-border bg-card p-3 lg:min-h-most-viewport">
        <button
          type="button"
          onClick={openCapture}
          className="flex items-center justify-center gap-2 rounded-lg border border-primary/40 bg-primary/15 px-3 py-2 font-mono text-primary text-sm transition-colors hover:bg-primary/20"
          title={`Quick capture (${MOD_KEY}+D)`}
        >
          <Plus size={14} /> Quick capture
        </button>

        <div className="relative">
          <Search
            size={12}
            className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            placeholder="filter dates / preview"
            value={search}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setSearch(event.target.value)
            }
            className="w-full rounded-lg border border-border bg-muted py-1.5 pr-2 pl-7 font-mono text-foreground text-xs placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div className="-mx-1 flex-1 space-y-1 overflow-y-auto px-1">
          {listLoading && (
            <p className="font-mono text-muted-foreground text-xs">Loading…</p>
          )}
          {listError && (
            <p className="font-mono text-status-red text-xs">
              Failed:{' '}
              {listErrorVal instanceof Error
                ? listErrorVal.message
                : String(listErrorVal)}
            </p>
          )}
          {!listLoading && filtered.length === 0 && (
            <p className="font-mono text-muted-foreground text-xs italic">
              No entries yet. Use Quick capture to write your first one.
            </p>
          )}
          {filtered.map((e) => {
            const active = e.date === effectiveDate
            return (
              <button
                type="button"
                key={e.date}
                onClick={(): void => setSelectedDate(e.date)}
                className={`w-full rounded-lg px-2 py-1.5 text-left transition-colors ${
                  active
                    ? 'border border-primary/40 bg-muted'
                    : 'border border-transparent hover:bg-muted'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`font-mono text-xs ${active ? 'text-primary' : 'text-foreground'}`}
                  >
                    {fmtRelDate(e.date)}
                  </span>
                  <span className="font-mono text-muted-foreground text-xs">
                    {e.entry_count} {e.entry_count === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
                <div
                  className="mt-0.5 truncate font-mono text-muted-foreground text-xs"
                  title={e.date}
                >
                  {e.date}
                </div>
                {e.preview && (
                  <div className="mt-1 line-clamp-2 text-muted-foreground text-xs">
                    {e.preview}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </aside>

      {/* Entry pane */}
      <main className="min-h-half-viewport rounded-xl border border-border bg-card p-4 lg:min-h-most-viewport">
        {!(effectiveDate || listLoading) && (
          <p className="font-mono text-muted-foreground text-sm">
            Select a date from the sidebar, or click Quick capture ({MOD_KEY}
            +D) to write a new entry.
          </p>
        )}

        {effectiveDate && (
          <>
            <div className="mb-3 flex items-center justify-between border-border border-b pb-3">
              <div>
                <div className="font-mono text-muted-foreground text-xs">
                  {fmtRelDate(effectiveDate)}
                </div>
                <div className="font-mono text-foreground text-sm">
                  {effectiveDate}
                </div>
              </div>
              <button
                type="button"
                onClick={handleOpenInEditor}
                disabled={openingEditor}
                className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                title="Open this file in your default markdown editor"
              >
                <ExternalLink size={12} />
                Open in editor
              </button>
            </div>

            {entryLoading && (
              <p className="font-mono text-muted-foreground text-sm">
                Loading…
              </p>
            )}
            {entryError && (
              <p className="font-mono text-sm text-status-red">
                Failed:{' '}
                {entryErrorVal instanceof Error
                  ? entryErrorVal.message
                  : String(entryErrorVal)}
              </p>
            )}
            {entry && <EntryBody entry={entry} />}
          </>
        )}
      </main>
    </div>
  )
}

/**
 * Renders the body of the selected field-notes entry: an optional preamble plus each
 * timestamped block. Falls back to rendering the raw markdown content when the
 * server didn't supply structured blocks (defensive against a stale client).
 */
function EntryBody({ entry }: { entry: FieldNotesEntry }): React.ReactElement {
  // Falls back to rendering raw content when blocks are absent (defensive
  // — server always sends them now, but this guards against a stale client
  // hitting an old build).
  if (!entry.blocks?.length) {
    return (
      <article className="prose prose-invert prose-sm max-w-none font-mono">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>
          {entry.content}
        </ReactMarkdown>
      </article>
    )
  }
  return (
    <div className="space-y-4">
      {entry.preamble && (
        <article className="prose prose-invert prose-sm max-w-none font-mono">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {entry.preamble}
          </ReactMarkdown>
        </article>
      )}
      {entry.blocks.map((block) => (
        <BlockView key={block.time} block={block} />
      ))}
    </div>
  )
}

/**
 * Renders a single timestamped block within a field-notes entry: a "## time" heading,
 * the block's markdown body, and (when present) the associated session links.
 */
function BlockView({ block }: { block: FieldNotesBlock }): React.ReactElement {
  return (
    <section className="-ml-3 border-border border-l-2 pl-3">
      <h3 className="mb-2 font-mono text-muted-foreground text-sm">
        ## {block.time}
      </h3>
      <article className="prose prose-invert prose-sm max-w-none font-mono">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{block.body}</ReactMarkdown>
      </article>
      {block.sessions.length > 0 && <SessionFooter sessions={block.sessions} />}
    </section>
  )
}

/**
 * Short human labels for each session-link tier, shown next to the tier dot in
 * the block footer so the relationship reads as words ("during"/"near"/"earlier")
 * rather than a raw enum value.
 */
const TIER_LABEL: Record<FieldNotesSessionLink['tier'], string> = {
  'active-during': 'during',
  adjacent: 'near',
  'same-day': 'earlier',
}
/**
 * Tailwind classes for the confidence dot per session-link tier: the strongest
 * match renders solid and the weakest as an outline, giving an at-a-glance
 * visual signal of how confidently the session is tied to the entry.
 */
const TIER_DOT: Record<FieldNotesSessionLink['tier'], string> = {
  // Strongest match → solid; weakest → outline. Visual signal of confidence.
  'active-during': 'bg-primary',
  adjacent: 'bg-primary/50',
  'same-day': 'bg-primary/20 border border-primary/40',
}

/**
 * Formats the time gap between a field-notes block and an adjacent session as a
 * compact "±Ns" / "±Nm" suffix, so near-miss session links show how close in
 * time they were. Returns an empty string when no delta is available.
 */
function fmtDelta(seconds?: number): string {
  if (seconds == null) return ''
  if (seconds < 60) return ` ±${seconds}s`
  return ` ±${Math.round(seconds / 60)}m`
}

/**
 * Renders the footer beneath a field-notes block linking to the Claude sessions that
 * overlap or sit near that block's timestamp. Each link carries a tier dot and
 * label so the reader can gauge how confidently the session is associated with
 * the entry.
 */
function SessionFooter({
  sessions,
}: {
  sessions: FieldNotesSessionLink[]
}): React.ReactElement {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-muted-foreground text-xs">
      <span>↳</span>
      {sessions.map((session, sessionIndex) => (
        <span
          key={session.session_id}
          className="inline-flex items-center gap-1"
        >
          {sessionIndex > 0 && <span className="text-muted-foreground">·</span>}
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${TIER_DOT[session.tier]}`}
            aria-hidden
          />
          <span className="text-muted-foreground">
            {TIER_LABEL[session.tier]}
            {session.tier === 'adjacent' ? fmtDelta(session.delta_seconds) : ''}
            :
          </span>
          <Link
            to="/sessions/$id"
            params={{ id: session.session_id }}
            className="inline-flex items-center gap-0.5 text-primary hover:underline"
            title={session.title ?? session.session_id}
          >
            {shortId(session.session_id)}
            {session.cwd && (
              <span className="text-muted-foreground">
                ·{projectFolder(session.cwd)}
              </span>
            )}
            <ArrowUpRight size={10} />
          </Link>
        </span>
      ))}
    </div>
  )
}
