import type React from 'react'
import type { StandardRange } from '@/lib/schemas'
import type { TokensQuery } from '@/lib/api'

/** Local alias for the shared range vocabulary, so the preset buttons below read as a fixed set rather than an open string. */
type Preset = StandardRange
/** The four quick-range buttons rendered in order; the canonical preset set every Tokens panel offers before falling back to a custom window. */
const PRESETS: Preset[] = ['today', '24h', '7d', '30d']

/** Props for {@link WindowControlBar} — owns the range + cwd state externally; `showCwd`/`showCustom` toggle off the extras for pages that don't support them. */
export interface WindowControlBarProps {
  value: TokensQuery
  onChange: (next: TokensQuery) => void
  cwdFilter?: string
  onClearCwd?: () => void
  showCwd?: boolean
  showCustom?: boolean
}

/** The viewer's IANA timezone, shown in the bar so custom from/to times read as local. Falls back to `'local'` where `Intl` is unavailable. */
const tzName: string =
  typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : 'local'

/**
 * Convert ISO → datetime-local input value (YYYY-MM-DDTHH:mm) in the user's
 * local zone. The native input doesn't accept timezone offsets.
 */
function isoToLocalInput(iso: string): string {
  const date = new Date(iso)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Inverse of {@link isoToLocalInput}: converts a `datetime-local` input value
 * (interpreted in the user's local zone) back to a UTC ISO string for the query.
 */
function localInputToIso(local: string): string {
  // local is "YYYY-MM-DDTHH:mm" in local time. new Date() treats it that way.
  return new Date(local).toISOString()
}

/**
 * Range + cwd-filter control strip shared across every Tokens-page
 * panel. Renders preset buttons (Today / 24h / 7d / 30d) plus an
 * optional custom-from/to picker and the current cwd-filter chip.
 * State is owned by the caller; this component is presentational.
 */
export function WindowControlBar({
  value,
  onChange,
  cwdFilter,
  onClearCwd,
  showCwd = true,
  showCustom = true,
}: WindowControlBarProps): React.ReactElement {
  const isCustom = 'from' in value
  const activePreset: Preset | null = isCustom ? null : value.range

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-border bg-card p-3">
      <div className="flex gap-1">
        {PRESETS.map((preset) => (
          <button
            type="button"
            key={preset}
            onClick={() =>
              onChange({
                range: preset,
                ...(cwdFilter ? { cwd: cwdFilter } : {}),
              })
            }
            className={`rounded px-3 py-1.5 font-mono text-xs transition-colors ${
              activePreset === preset
                ? 'bg-primary/20 text-primary'
                : 'text-muted-foreground hover:bg-muted hover:text-muted-foreground'
            }`}
          >
            {preset}
          </button>
        ))}
        {showCustom && (
          <button
            type="button"
            onClick={(): void => {
              const to = new Date()
              const from = new Date(to.getTime() - 24 * 3600 * 1000)
              onChange({
                from: from.toISOString(),
                to: to.toISOString(),
                ...(cwdFilter ? { cwd: cwdFilter } : {}),
              })
            }}
            className={`rounded px-3 py-1.5 font-mono text-xs transition-colors ${
              isCustom
                ? 'bg-primary/20 text-primary'
                : 'text-muted-foreground hover:bg-muted hover:text-muted-foreground'
            }`}
          >
            custom
          </button>
        )}
      </div>

      {showCustom && isCustom && (
        <div className="flex items-center gap-2 text-xs">
          <input
            type="datetime-local"
            value={isoToLocalInput(value.from)}
            onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
              onChange({
                from: localInputToIso(e.target.value),
                to: value.to,
                ...(cwdFilter ? { cwd: cwdFilter } : {}),
              })
            }
            className="rounded border border-border bg-background px-2 py-1 font-mono text-foreground"
          />
          <span className="text-muted-foreground">→</span>
          <input
            type="datetime-local"
            value={isoToLocalInput(value.to)}
            onChange={(e: React.ChangeEvent<HTMLInputElement>): void =>
              onChange({
                from: value.from,
                to: localInputToIso(e.target.value),
                ...(cwdFilter ? { cwd: cwdFilter } : {}),
              })
            }
            className="rounded border border-border bg-background px-2 py-1 font-mono text-foreground"
          />
        </div>
      )}

      <span className="ml-auto font-mono text-muted-foreground text-xs">
        TZ: {tzName}
      </span>

      {showCwd && cwdFilter && onClearCwd && (
        <button
          type="button"
          onClick={onClearCwd}
          className="flex items-center gap-1 rounded bg-primary/10 px-2 py-1 font-mono text-primary text-xs hover:bg-primary/20"
          title="Clear cwd filter"
        >
          cwd: {cwdFilter}
          <span className="ml-1">×</span>
        </button>
      )}
    </div>
  )
}
