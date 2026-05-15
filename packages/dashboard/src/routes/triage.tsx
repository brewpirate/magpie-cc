import {
  SCORE_PER_HOUR_AMBER_THRESHOLD,
  SCORE_PER_HOUR_RED_THRESHOLD,
} from '@helios/core'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useTriageSessions } from '@/hooks/useQueries'
import { fmtSpan, relTime, shortCwd } from '@/lib/format'
import type { TriageSession } from '@/lib/schemas'

type Range = '24h' | '7d' | '30d'

const VALID_RANGES: Range[] = ['24h', '7d', '30d']

export const Route = createFileRoute('/triage')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as Range),
  }),
  component: TriagePage,
})

function toneFor(scorePerHour: number): {
  text: string
  marker: string
} {
  if (scorePerHour >= SCORE_PER_HOUR_RED_THRESHOLD) {
    return { text: 'text-status-red', marker: '⚠' }
  }
  if (scorePerHour >= SCORE_PER_HOUR_AMBER_THRESHOLD) {
    return { text: 'text-status-amber', marker: '●' }
  }
  return { text: 'text-status-green', marker: '◯' }
}

function formatBreakdown(session: TriageSession): string {
  const parts: string[] = []
  if (session.by_kind['duplicate-tool'] > 0) {
    parts.push(`dup ${session.by_kind['duplicate-tool']}`)
  }
  if (session.by_kind['tool-error'] > 0) {
    parts.push(`err ${session.by_kind['tool-error']}`)
  }
  if (session.by_kind['stderr-retry'] > 0) {
    parts.push(`retry ${session.by_kind['stderr-retry']}`)
  }
  if (session.by_kind['thinking-spike'] > 0) {
    parts.push(`think ${session.by_kind['thinking-spike']}`)
  }
  if (session.by_kind['time-gap'] > 0) {
    parts.push(`gap ${session.by_kind['time-gap']}`)
  }
  if (session.by_kind['plan-mode-no-exit'] > 0) {
    parts.push(`plan ${session.by_kind['plan-mode-no-exit']}`)
  }
  if (session.by_kind['task-reminder'] > 0) {
    parts.push(`reminder ${session.by_kind['task-reminder']}`)
  }
  if (session.by_kind['rare-command'] > 0) {
    parts.push(`rare ${session.by_kind['rare-command']}`)
  }
  if (session.by_kind['output-collapse'] > 0) {
    parts.push(`out ${session.by_kind['output-collapse']}`)
  }
  return parts.join(' · ')
}

function TriagePage() {
  const { range } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data, isLoading, error } = useTriageSessions({ range })

  return (
    <div className="mx-auto max-w-screen-xl space-y-4 px-6 py-6">
      <header className="space-y-1">
        <h1 className="font-semibold text-foreground text-lg">Triage</h1>
        <p className="font-mono text-muted-foreground text-xs">
          Recent sessions ranked by struggle score. Click a row to inspect.
        </p>
      </header>

      <div className="flex items-center gap-2 font-mono text-xs">
        {VALID_RANGES.map((option) => (
          <button
            type="button"
            key={option}
            onClick={() =>
              navigate({ search: { range: option } }).catch(() => {})
            }
            className={`rounded border px-2 py-1 transition-colors ${
              range === option
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            {option}
          </button>
        ))}
      </div>

      {isLoading && (
        <p className="font-mono text-muted-foreground text-xs">Loading…</p>
      )}
      {error && (
        <p className="font-mono text-status-red text-xs">
          Failed to load triage:{' '}
          {error instanceof Error ? error.message : String(error)}
        </p>
      )}

      {data && data.sessions.length === 0 && (
        <div className="rounded-xl border border-border bg-card p-6 text-center font-mono text-muted-foreground text-xs">
          No struggle signals in the {range} window. Scanned {data.scanned}{' '}
          session
          {data.scanned === 1 ? '' : 's'}.
        </div>
      )}

      {data && data.sessions.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="w-full font-mono text-xs">
            <thead className="border-border border-b bg-muted/30 text-[10px] text-muted-foreground uppercase tracking-widest">
              <tr>
                <th className="px-3 py-2 text-left">Rate / Total</th>
                <th className="px-3 py-2 text-left">Project</th>
                <th className="px-3 py-2 text-left">Session</th>
                <th className="px-3 py-2 text-left">Breakdown</th>
                <th className="px-3 py-2 text-left">Started</th>
                <th className="px-3 py-2 text-left">Duration</th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.map((session) => {
                // Tone applies to the rate — that's the axis we're ranking
                // by, so the colour must follow it. Raw total is shown
                // alongside as supplementary context.
                const tone = toneFor(session.score_per_hour)
                return (
                  <tr
                    key={session.session_id}
                    className="border-border/50 border-t transition-colors hover:bg-muted/20"
                  >
                    <td className="px-3 py-2">
                      <span className={`tabular-nums ${tone.text}`}>
                        {tone.marker} {session.score_per_hour.toFixed(1)}/h
                      </span>
                      <span className="ml-2 text-muted-foreground tabular-nums">
                        · {session.score}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-foreground">
                      {shortCwd(session.cwd)}
                    </td>
                    <td className="px-3 py-2">
                      <Link
                        to="/sessions/$id"
                        params={{ id: session.session_id }}
                        className="text-primary hover:underline"
                      >
                        {session.session_id.slice(0, 8)}…
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {formatBreakdown(session)}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {relTime(session.started_at)}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {fmtSpan(session.started_at, session.ended_at)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="border-border border-t px-3 py-2 font-mono text-[10px] text-muted-foreground">
            {data.sessions.length} of {data.scanned} scanned sessions had
            signals
          </div>
        </div>
      )}
    </div>
  )
}
