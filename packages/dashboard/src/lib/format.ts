/**
 * Shared formatting utilities used across multiple panel components.
 */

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
