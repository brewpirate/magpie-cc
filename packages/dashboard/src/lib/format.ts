/**
 * Shared formatting utilities used across multiple panel components.
 */

import { splitMcpToolName } from '@helios/core'

/**
 * Formats a timestamp as a human-readable relative time string.
 *
 * @param ts - ISO timestamp string or null
 * @returns Relative time string like "5m ago" or an em dash for null input
 */
export function relTime(ts: string | null): string {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return `${Math.floor(d / 86_400_000)}d ago`
}

/**
 * Formats a large number with K/M suffixes for compact display.
 *
 * @param n - Number to format
 * @returns Formatted string like "1.2M", "500K", or "42"
 */
export function fmtK(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`
  return String(n)
}

/**
 * Formats a token count with K/M suffixes. Returns '—' for null/undefined.
 *
 * @param n - Token count or null/undefined
 * @returns Formatted string like "1.2M", "500K", "42", or "—"
 */
export function fmtTokens(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

/**
 * Formats a USD cost value. Returns '—' for null/undefined.
 * Omits cents for amounts ≥$100 to keep the display compact.
 *
 * @param n - Cost in USD or null/undefined
 * @returns Formatted string like "$1,234", "$12.34", or "—"
 */
export function fmtCost(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n >= 100) return `$${n.toFixed(0)}`
  return `$${n.toFixed(2)}`
}

/**
 * Formats a large integer with B/M/k suffixes, two decimals at billions.
 * Unlike {@link fmtTokens}, this keeps a decimal at the thousands tier and
 * is intended for raw token volumes (billable counts) that span many orders
 * of magnitude.
 *
 * @param value - Number to format
 * @returns Formatted string like "1.23B", "4.5M", "12.3k", or "950"
 */
export function fmtBigInt(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`
  return value.toLocaleString()
}

/**
 * Formats a millisecond duration compactly. Returns '—' for null.
 *
 * @param ms - Duration in milliseconds or null
 * @returns Formatted string like "1.2s", "340ms", or "—"
 */
export function fmtMs(ms: number | null | undefined): string {
  if (ms == null) return '—'
  if (ms >= 1_000) return `${(ms / 1_000).toFixed(1)}s`
  return `${Math.round(ms)}ms`
}

const MS_PER_SECOND = 1_000
const MS_PER_MINUTE = 60 * MS_PER_SECOND
export const MS_PER_HOUR = 60 * MS_PER_MINUTE

/**
 * Formats a millisecond duration with minute/second breakdown for values
 * that can run long (tool-call latencies, session durations). Returns '—'
 * for null. Below one second it falls through to `{n}ms`.
 *
 * @param ms - Duration in milliseconds or null
 * @returns Formatted string like "9m 27s", "30.6s", "777ms", or "—"
 */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null) return '—'
  if (ms < MS_PER_SECOND) return `${ms}ms`
  if (ms < MS_PER_MINUTE) return `${(ms / MS_PER_SECOND).toFixed(1)}s`
  const minutes = Math.floor(ms / MS_PER_MINUTE)
  const seconds = Math.round((ms % MS_PER_MINUTE) / MS_PER_SECOND)
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`
}

/**
 * Difference between two ISO timestamps in milliseconds, clamped to zero.
 * When `endedAt` is missing the function falls back to `Date.now()` — a
 * live session has been running *from start until now*, which is the span
 * the identity strip and session-list cards want to show. Returns null
 * only when `startedAt` itself is missing (no anchor to measure from).
 *
 * @param startedAt - ISO timestamp string for the session start, or null
 * @param endedAt - ISO timestamp string for the session end, or null
 * @returns Span in milliseconds, or null when start is missing
 */
export function durationMs(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
): number | null {
  if (!startedAt) return null
  const endMs = endedAt ? new Date(endedAt).getTime() : Date.now()
  return Math.max(0, endMs - new Date(startedAt).getTime())
}

/**
 * Long-running session span formatter — handles the full minutes-to-days
 * range. Sessions can be a 30-second smoke test or a 20-day idle window, so
 * the unit picker spans both ends; we drop sub-second precision because
 * at this scale it stops being informative.
 *
 * Differs from {@link fmtDuration} by handling the hour scale natively
 * (`14h 8m`) rather than overflowing into "843m" — needed because session
 * detail and the longest-session highlight tile routinely render 24h+
 * durations.
 *
 * @param startedAt - ISO timestamp for the session start, or null
 * @param endedAt - ISO timestamp for the session end, or null
 * @returns Formatted string like "488h 23m", "47m 12s", "30s", or "—"
 */
export function fmtSpan(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
): string {
  const ms = durationMs(startedAt, endedAt)
  if (ms == null) return '—'
  if (ms < MS_PER_MINUTE) {
    return `${Math.round(ms / MS_PER_SECOND)}s`
  }
  if (ms < MS_PER_HOUR) {
    const minutes = Math.floor(ms / MS_PER_MINUTE)
    const seconds = Math.round((ms % MS_PER_MINUTE) / MS_PER_SECOND)
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`
  }
  const hours = Math.floor(ms / MS_PER_HOUR)
  const minutes = Math.round((ms % MS_PER_HOUR) / MS_PER_MINUTE)
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

/**
 * Strips the `/home/<user>` or `/Users/<user>` prefix from a cwd, replacing
 * it with `~`. Returns '—' for null/empty input.
 *
 * @param cwd - Working directory path or null
 * @returns Path with the home prefix collapsed to `~`
 */
export function shortCwd(cwd: string | null | undefined): string {
  if (!cwd) return '—'
  return cwd.replace(/^\/(?:home|Users)\/[^/]+/, '~')
}

/**
 * Splits a cwd into a muted parent segment and a foreground leaf name, for
 * rendering project paths where the eye should latch onto the leaf. The
 * parent retains its trailing slash so `parent + name` reconstructs the
 * shortened path.
 *
 * @param cwd - Working directory path or null
 * @returns `{ parent, name }` — parent is '' when the path has no slash
 */
export function splitCwd(cwd: string | null | undefined): {
  parent: string
  name: string
} {
  const short = shortCwd(cwd)
  const lastSlash = short.lastIndexOf('/')
  if (lastSlash === -1) return { parent: '', name: short }
  return {
    parent: `${short.slice(0, lastSlash)}/`,
    name: short.slice(lastSlash + 1),
  }
}

/**
 * Returns just the leaf folder name from a project path, dropping the parent
 * directories. Useful for compact UI labels (event log rows, treemap leaves,
 * link chips) where the full path would crowd out other content. Returns '—'
 * for null/empty input, matching the placeholder convention used by sibling
 * formatters in this file. The root path `'/'` returns itself — there is no
 * folder to extract. Trailing-slash paths like `'/foo/'` return `''`, which
 * matches the behavior of the inline `split('/').pop()` copies callers will
 * be migrated from. See {@link splitCwd} when both the parent and the leaf
 * are needed.
 *
 * @param path - Project or working directory path, or null
 * @returns The trailing folder segment (e.g. 'helios' for '/home/user/helios')
 */
export function projectFolder(path: string | null | undefined): string {
  if (!path) return '—'
  if (path === '/') return '/'
  const lastSlash = path.lastIndexOf('/')
  if (lastSlash === -1) return path
  return path.slice(lastSlash + 1)
}

/**
 * Truncate a UUID / session id to its first 8 characters for compact
 * display in badges, link text, and table cells. The full id stays
 * available in the underlying value — this is a display-only shortener.
 *
 * @param id - Full identifier string
 * @returns First 8 characters
 */
export function shortId(id: string): string {
  return id.slice(0, 8)
}

/**
 * Shortens a Claude model identifier for display: drops the `claude-` prefix
 * and any trailing `-YYYYMMDD` date stamp. Returns '—' for null input.
 *
 * @param model - Full model id like `claude-opus-4-7-20251001` or null
 * @returns Shortened id like `opus-4-7`
 */
export function shortModel(model: string | null | undefined): string {
  if (!model) return '—'
  return model.replace(/^claude-/, '').replace(/-\d{8}$/, '')
}

/**
 * Rewrites an MCP tool name from the `mcp__<server>__<tool>` wire format to
 * the readable `mcp/<server>/<tool>` form. Server names may themselves
 * contain underscores, so this splits on the `__` separator rather than a
 * character class. Non-MCP names pass through unchanged.
 *
 * @param name - Tool name, possibly in `mcp__server__tool` form
 * @returns Readable name like `mcp/playwright/browser_click`
 */
export function shortenToolName(name: string): string {
  const parsed = splitMcpToolName(name)
  if (parsed === null || parsed.tool === '') return name
  return `mcp/${parsed.server}/${parsed.tool}`
}

/**
 * Render an ISO date (YYYY-MM-DD) as "Mon 12" using the user's locale. Appends
 * a midnight time so the `Date` parses in local time rather than UTC — avoids
 * the off-by-one that bites when the user's offset is west of UTC and
 * "2026-05-13" becomes "2026-05-12" after the implicit Z.
 */
export function formatShortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  return date.toLocaleDateString(undefined, { month: 'short', day: '2-digit' })
}
