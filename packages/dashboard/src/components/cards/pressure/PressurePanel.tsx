import type { PressureData } from '@magpie/core'
import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useCompactionCliff, usePressure } from '@/hooks/useQueries'
import { shortId } from '@/lib/format'
import type { ApiErrorRow, RangePreset } from '@/lib/schemas'

/**
 * Local alias for `PressureData` (the core schema name); the panel
 * reads as `PressureResponse` for consistency with the other
 * migrated cards that all use `XResponse` for the lifecycle-
 * wrapper's data shape.
 */
type PressureResponse = PressureData

/** Local alias for the shared {@link RangePreset} preset union; lets this panel refer to its time-window prop as a short `Range` while staying tied to the one canonical vocabulary. `RangePreset` (not `StandardRange`) because the unified `PageInputs.range` it reads can be `'all'`, and the only consumer here (`useCompactionCliff`) takes `range: string`, so no narrowing is needed. */
type Range = RangePreset

/** Milliseconds in a minute — named so {@link relativeTime}'s bucket thresholds read as durations rather than raw magic numbers. */
const MS_IN_MINUTE = 60_000
/** Milliseconds in an hour — see {@link MS_IN_MINUTE}. */
const MS_IN_HOUR = 3_600_000
/** Milliseconds in a day — see {@link MS_IN_MINUTE}. */
const MS_IN_DAY = 86_400_000

/** Renders how long ago an error occurred as a coarse "Xm/Xh/Xd ago" string for the error feed's primary line, so recency reads instantly without parsing a full timestamp. */
function relativeTime(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime()
  if (delta < MS_IN_MINUTE) return 'just now'
  if (delta < MS_IN_HOUR) return `${Math.floor(delta / MS_IN_MINUTE)}m ago`
  if (delta < MS_IN_DAY) return `${Math.floor(delta / MS_IN_HOUR)}h ago`
  return `${Math.floor(delta / MS_IN_DAY)}d ago`
}

/** Formats an error's absolute timestamp as a compact local "MMM DD HH:mm" (24-hour) line shown under the relative time, so an operator can pin down exactly when an error happened, not just "2h ago". */
function formatClock(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

/** Picks the most useful display label for an error row, falling back when the message is empty and stripping the `claude_code.` event-name prefix so the feed shows the meaningful part. */
function cleanLabel(value: string | null, fallback: string): string {
  const raw = (value ?? fallback).trim()
  if (raw.length === 0) return fallback
  return raw.replace(/^claude_code\./, '')
}

/** Plain-English gloss for each HTTP status the API emits, shown beside the code in the error feed so an operator doesn't have to recall what e.g. 529 means. */
const STATUS_MEANING: Record<string, string> = {
  '400': 'bad request',
  '401': 'unauthorized',
  '403': 'forbidden',
  '404': 'not found',
  '408': 'request timeout',
  '413': 'payload too large',
  '429': 'rate limited',
  '500': 'server error',
  '502': 'bad gateway',
  '503': 'unavailable',
  '504': 'gateway timeout',
  '529': 'overloaded',
}

/** Trims the noisy `claude-` prefix and trailing date stamp off a model id so the error feed shows a compact, human-readable model name. */
function shortModel(model: string | null): string | null {
  if (!model) return null
  return model.replace(/^claude-/, '').replace(/-\d{8}$/, '')
}

/** Picks the badge color classes for an HTTP status code so error severity reads visually — 5xx red, 429/4xx amber, everything else neutral — letting an operator triage the error feed by color rather than reading every code. */
function statusTone(status: string | null): string {
  if (!status) return 'border-border bg-muted/40 text-muted-foreground'
  const code = parseInt(status, 10)
  if (Number.isNaN(code)) {
    return 'border-border bg-muted/40 text-muted-foreground'
  }
  if (code >= 500)
    return 'border-status-red/40 bg-status-red/10 text-status-red'
  if (code === 429 || (code >= 400 && code < 500))
    return 'border-status-amber/40 bg-status-amber/10 text-status-amber'
  return 'border-border bg-muted/40 text-muted-foreground'
}

/**
 * One row in the recent-api-errors feed. Renders the relative time,
 * absolute clock, error label, model/session metadata, and a colored
 * status-code badge.
 */
function ApiErrorRowView({
  row,
  zebra,
}: {
  row: ApiErrorRow
  zebra: boolean
}): React.ReactElement {
  const label = cleanLabel(row.error_message, row.event_name ?? 'api error')
  const model = shortModel(row.model)
  const session = row.session_id ? shortId(row.session_id) : null
  const statusMeaning = row.status_code
    ? (STATUS_MEANING[row.status_code] ?? null)
    : null
  const hasMeta =
    row.status_code != null ||
    row.attempt_count != null ||
    (row.tool_name != null && row.tool_name.length > 0)
  const titleParts = [
    row.timestamp,
    row.error_message ?? null,
    session ? `session ${row.session_id}` : null,
  ].filter(Boolean)
  return (
    <div
      className={`grid-pressure-row grid items-start gap-x-3 gap-y-0.5 rounded-md px-2 py-1.5 ${
        zebra ? 'bg-background/60' : 'bg-transparent'
      }`}
      title={titleParts.join('\n')}
    >
      <span
        aria-hidden
        className="mt-1.5 size-1.5 shrink-0 rounded-full bg-status-red"
      />
      <div className="flex flex-col">
        <span className="font-mono text-foreground text-xs">
          {row.timestamp ? relativeTime(row.timestamp) : '—'}
        </span>
        <span className="font-mono text-muted-foreground text-xs">
          {row.timestamp ? formatClock(row.timestamp) : '—'}
        </span>
      </div>
      <div className="flex min-w-0 flex-col">
        <span
          className="truncate font-mono text-status-red text-xs"
          title={row.error_message ?? row.event_name ?? undefined}
        >
          {label}
        </span>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0 font-mono text-muted-foreground text-xs">
          {row.tool_name && <span>tool: {row.tool_name}</span>}
          {model && <span>{model}</span>}
          {row.speed && row.speed !== 'normal' && <span>{row.speed}</span>}
          {session && <span>session: {session}</span>}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <div className="flex flex-wrap items-center justify-end gap-1">
          {row.status_code && (
            <span
              className={`rounded-md border px-1.5 py-0.5 font-mono text-xs ${statusTone(row.status_code)}`}
              title={statusMeaning ?? undefined}
            >
              {row.status_code}
              {statusMeaning && ` ${statusMeaning}`}
            </span>
          )}
          {row.attempt_count != null && (
            <span
              className="rounded-md border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-muted-foreground text-xs"
              title="retry attempts"
            >
              ×{row.attempt_count}
            </span>
          )}
        </div>
        {!hasMeta && (
          <span
            className="font-mono text-muted-foreground text-xs"
            title="OTEL emitter did not include status_code, attempt_count, or tool_name for this event"
          >
            no detail
          </span>
        )}
      </div>
    </div>
  )
}

/** Severity level for a stat tile, driving its color; kept abstract (not raw color names) so callers express "this is alarming" and {@link TONE_CLASS} owns the actual color choice. */
type Tone = 'neutral' | 'warn' | 'alert'

/** Maps each {@link Tone} to its text-color token, so a stat's severity (neutral/warn/alert) renders as a consistent color across every {@link StatTile}. */
const TONE_CLASS: Record<Tone, string> = {
  neutral: 'text-foreground',
  warn: 'text-status-amber',
  alert: 'text-status-red',
}

/** A single headline stat in the pressure panel's KPI row — a large number with a label and optional hint, toned by {@link TONE_CLASS} so an at-risk figure (queue depth, backpressure) jumps out red/amber. */
function StatTile({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string
  value: number | string
  hint?: string
  tone?: Tone
}): React.ReactElement {
  const toneClass = TONE_CLASS[tone]
  return (
    <div className="rounded-card border border-border bg-muted/30 px-4 py-3">
      <span className="kicker">{label}</span>
      <p className={`mt-1 font-bold font-mono text-3xl ${toneClass}`}>
        {value}
      </p>
      {hint && (
        <p className="mt-0.5 font-mono text-muted-foreground text-xs">{hint}</p>
      )}
    </div>
  )
}

/**
 * Body of the loaded card: KPI row (3 stat tiles) + optional detail
 * sections (recent API errors, multi-compaction sessions) + empty
 * state when nothing's burning. The compaction-cliff query is a
 * non-blocking secondary hook called inside the body — its absence
 * shouldn't gate the stat tiles.
 */
function PressureBody({
  data,
  range,
}: {
  data: PressureResponse
  range: Range
}): React.ReactElement {
  const { data: cliffData } = useCompactionCliff(range)
  const cliffSessions = cliffData?.sessions ?? []
  const retryCount = data.retry_exhaustion_count ?? 0
  const compactionCount = data.compaction_count ?? 0
  const errors = data.recent_api_errors ?? []
  const errorCount = errors.length

  const retryTone: Tone = retryCount > 0 ? 'warn' : 'neutral'
  const errorTone: Tone = errorCount > 0 ? 'alert' : 'neutral'

  const hasErrors = errors.length > 0
  const hasCliff = cliffSessions.length > 0
  const hasDetail = hasErrors || hasCliff

  if (!hasDetail && retryCount === 0 && compactionCount === 0) {
    return (
      <EmptyState
        message="No pressure detected"
        detail="No retries exhausted, no compactions, no recent API errors."
      />
    )
  }

  return (
    <>
      <div className="grid @2xl/card:grid-cols-3 @sm/card:grid-cols-2 grid-cols-1 gap-3">
        <StatTile
          label="Retry exhaustion"
          value={retryCount}
          hint={`≥${data.retry_threshold ?? 10} attempts`}
          tone={retryTone}
        />
        <StatTile label="Compactions" value={compactionCount} />
        <StatTile
          label="API errors"
          value={errorCount}
          hint="recent"
          tone={errorTone}
        />
      </div>

      {hasDetail && (
        <div
          className={`mt-4 grid grid-cols-1 gap-4 ${
            hasErrors && hasCliff ? '@2xl/card:grid-cols-2' : ''
          }`}
        >
          {hasErrors && (
            <div className="rounded-card border border-border bg-muted/20 p-3">
              <div className="mb-2 flex items-baseline justify-between">
                <p className="kicker">Recent API errors</p>
                <p className="font-mono text-muted-foreground text-xs">
                  showing {errors.length} most recent
                </p>
              </div>
              <div className="max-h-72 overflow-auto pr-1">
                {errors.map((apiError, errorIndex) => (
                  <ApiErrorRowView
                    key={`${apiError.timestamp}-${apiError.event_name}-${apiError.session_id ?? ''}`}
                    row={apiError}
                    zebra={errorIndex % 2 === 1}
                  />
                ))}
              </div>
            </div>
          )}

          {hasCliff && (
            <div className="rounded-card border border-border bg-muted/20 p-3">
              <p className="kicker mb-2">Multi-compaction sessions</p>
              <div className="max-h-48 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Session</TableHead>
                      <TableHead className="text-right">×</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="text-right">Tokens</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cliffSessions.map((session) => (
                      <TableRow key={session.session_id}>
                        <TableCell className="max-w-36 truncate font-mono text-muted-foreground">
                          {session.title ?? shortId(session.session_id)}
                        </TableCell>
                        <TableCell className="text-right font-mono text-status-amber">
                          {session.compaction_count}
                        </TableCell>
                        <TableCell className="text-right font-mono text-muted-foreground">
                          {session.cost_usd != null
                            ? `$${session.cost_usd.toFixed(3)}`
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-muted-foreground">
                          {session.total_tokens != null
                            ? `${(session.total_tokens / 1000).toFixed(0)}k`
                            : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/**
 * Shows retry exhaustion counts, compaction events, recent API
 * errors, and sessions that hit the compaction cliff multiple times.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome
 * (title only — the 3-stat KPI row would be too wide for the actions
 * slot so it stays in the body), {@link MagpieQueryCard} owns
 * lifecycle.
 */
export function PressurePanel(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Active window from page context (uniform card-library signature,
  // #338 Slice 1) — the panel always renders inside a <PageProvider>;
  // it threads the range down to PressureBody's compaction-cliff query.
  const { range } = usePageContext()
  const query = usePressure()

  return (
    <MagpieCard
      id={id}
      title="System Pressure"
      defaultColSpan={12}
      defaultRowSpan={4}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="system pressure">
        {(loaded: PressureResponse): React.ReactElement => (
          <PressureBody data={loaded} range={range} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
