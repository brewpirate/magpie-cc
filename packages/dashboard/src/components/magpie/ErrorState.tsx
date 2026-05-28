import { AlertCircle, RotateCw } from 'lucide-react'
import type React from 'react'

/**
 * Props for {@link ErrorState}. `label`, if supplied, prefixes the
 * banner text with `"<label>: "` so the operator can tell which panel
 * failed when multiple errors stack on one screen. `onRetry`, when
 * supplied, renders a small inline retry button — typically wired by
 * {@link MagpieQueryCard} to the underlying `query.refetch`.
 */
export interface ErrorStateProps {
  /**
   * The error to render. Accepts `unknown` because TanStack Query
   * surfaces `error` as `Error | null` but callers may also pass raw
   * strings or thrown objects from non-Error sources; the message
   * extraction in the component normalises the three shapes.
   */
  error: unknown
  /** Optional human label prefixed to the message (no trailing colon
   *  needed — the component adds `": "`). */
  label?: string
  /** Click handler for the inline retry button. When omitted, the
   *  button is not rendered — keeps the banner compact for non-
   *  retryable errors. */
  onRetry?: () => void
}

/**
 * Inline error banner for panels whose query failed. Renders an
 * `AlertCircle` icon, the (optionally labelled) error message in a
 * monospace font, and — when `onRetry` is supplied — a small
 * `RotateCw` retry button on the right.
 *
 * Visual parity with the legacy `<PanelError/>` in `ui/PanelError.tsx`
 * is intentional: this primitive is the eventual replacement for that
 * component. Issue #224 / PR 1 ships them side-by-side; the
 * `PanelError` migration happens once panels start adopting
 * {@link MagpieQueryCard}.
 */
export function ErrorState({
  error,
  label,
  onRetry,
}: ErrorStateProps): React.ReactElement {
  // Normalise three error shapes the dashboard sees in practice:
  // - `Error` instances from TanStack Query (the common case)
  // - bare strings (legacy code paths that throw `"message"`)
  // - everything else (defensive default)
  let message: string = 'Request failed'
  if (error instanceof Error) {
    message = error.message
  } else if (typeof error === 'string') {
    message = error
  }

  return (
    <div className="flex items-start gap-2 rounded-lg border border-status-red/30 bg-status-red/10 p-3 text-status-red text-xs">
      <AlertCircle size={14} className="mt-0.5 shrink-0" />
      <div className="flex-1 break-all font-mono">
        {label ? `${label}: ` : ''}
        {message}
      </div>
      {onRetry !== undefined && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded p-1 hover:bg-status-red/10"
          title="Retry"
          aria-label="Retry"
        >
          <RotateCw size={12} />
        </button>
      )}
    </div>
  )
}
