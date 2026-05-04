import type { TokensQuery } from '@/lib/api'

type Preset = 'today' | '24h' | '7d' | '30d'
const PRESETS: Preset[] = ['today', '24h', '7d', '30d']

export interface WindowControlBarProps {
  value: TokensQuery
  onChange: (next: TokensQuery) => void
  cwdFilter?: string
  onClearCwd?: () => void
  showCwd?: boolean
  showCustom?: boolean
}

const tzName =
  typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : 'local'

// Convert ISO → datetime-local input value (YYYY-MM-DDTHH:mm) in the user's
// local zone. The native input doesn't accept timezone offsets.
function isoToLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function localInputToIso(local: string): string {
  // local is "YYYY-MM-DDTHH:mm" in local time. new Date() treats it that way.
  return new Date(local).toISOString()
}

export function WindowControlBar({
  value,
  onChange,
  cwdFilter,
  onClearCwd,
  showCwd = true,
  showCustom = true,
}: WindowControlBarProps) {
  const isCustom = 'from' in value
  const activePreset: Preset | null = isCustom ? null : value.range

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface p-3">
      <div className="flex gap-1">
        {PRESETS.map((p) => (
          <button
            type="button"
            key={p}
            onClick={() =>
              onChange({ range: p, ...(cwdFilter ? { cwd: cwdFilter } : {}) })
            }
            className={`rounded px-3 py-1.5 font-mono text-xs transition-colors ${
              activePreset === p
                ? 'bg-accent/20 text-accent'
                : 'text-text-subtle hover:bg-surface-2 hover:text-text-dim'
            }`}
          >
            {p}
          </button>
        ))}
        {showCustom && (
          <button
            type="button"
            onClick={() => {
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
                ? 'bg-accent/20 text-accent'
                : 'text-text-subtle hover:bg-surface-2 hover:text-text-dim'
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
            onChange={(e) =>
              onChange({
                from: localInputToIso(e.target.value),
                to: value.to,
                ...(cwdFilter ? { cwd: cwdFilter } : {}),
              })
            }
            className="rounded border border-border bg-bg px-2 py-1 font-mono text-text"
          />
          <span className="text-text-subtle">→</span>
          <input
            type="datetime-local"
            value={isoToLocalInput(value.to)}
            onChange={(e) =>
              onChange({
                from: value.from,
                to: localInputToIso(e.target.value),
                ...(cwdFilter ? { cwd: cwdFilter } : {}),
              })
            }
            className="rounded border border-border bg-bg px-2 py-1 font-mono text-text"
          />
        </div>
      )}

      <span className="ml-auto font-mono text-text-subtle text-xs">
        TZ: {tzName}
      </span>

      {showCwd && cwdFilter && onClearCwd && (
        <button
          type="button"
          onClick={onClearCwd}
          className="flex items-center gap-1 rounded bg-accent/10 px-2 py-1 font-mono text-accent text-xs hover:bg-accent/20"
          title="Clear cwd filter"
        >
          cwd: {cwdFilter}
          <span className="ml-1">×</span>
        </button>
      )}
    </div>
  )
}
