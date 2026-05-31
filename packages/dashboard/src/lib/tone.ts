/**
 * Shared tone helpers — map a metric value to a Tailwind text-color class.
 *
 * Extracted per `broken-windows.md` once the same threshold ladders had been
 * inline-copied across ~8 panels with subtly divergent cutoffs. Consolidating
 * here means a card on one page tones a value the same way as a card on
 * another. Each function documents its threshold ladder; if a panel needs a
 * genuinely different ladder, add a named function here rather than inlining.
 *
 * All functions return a `text-*` class string for use with `mergeClassNames()`.
 */

/**
 * Green-good ratio tone for 0–1 rates where higher is better
 * (cache hit rate, session success rate, cache-savings %).
 *
 * Ladder: ≥0.9 green · ≥0.7 foreground · ≥0.5 amber · else red.
 *
 * @param rate - Ratio in the 0–1 range
 */
export function ratioTone(rate: number): string {
  if (rate >= 0.9) return 'text-status-green'
  if (rate >= 0.7) return 'text-foreground'
  if (rate >= 0.5) return 'text-status-amber'
  return 'text-status-red'
}

/**
 * Stricter green-good ratio tone for rates that should sit near-perfect,
 * such as edit-acceptance rate. Same shape as {@link ratioTone} but the
 * green/foreground cutoffs are higher.
 *
 * Ladder: ≥0.95 green · ≥0.8 foreground · ≥0.5 amber · else red.
 *
 * @param rate - Ratio in the 0–1 range
 */
export function acceptRateTone(rate: number): string {
  if (rate >= 0.95) return 'text-status-green'
  if (rate >= 0.8) return 'text-foreground'
  if (rate >= 0.5) return 'text-status-amber'
  return 'text-status-red'
}

/**
 * Red-bad tone for 0–1 error/failure rates where higher is worse.
 *
 * Ladder: ≥0.05 red · ≥0.01 amber · else `lowTone`.
 *
 * @param rate - Error ratio in the 0–1 range
 * @param lowTone - Class for the "good" low-error case. Defaults to
 *   `text-muted-foreground` (neutral); pass `text-status-green` when zero
 *   errors should read as actively good.
 */
export function errorRateTone(
  rate: number,
  lowTone = 'text-muted-foreground',
): string {
  if (rate >= 0.05) return 'text-status-red'
  if (rate >= 0.01) return 'text-status-amber'
  return lowTone
}

/**
 * Latency tone for millisecond durations where higher is worse.
 *
 * Ladder: null → muted · ≥30s red · ≥5s amber · <500ms green · else
 * foreground.
 *
 * @param ms - Duration in milliseconds or null
 */
export function latencyTone(ms: number | null | undefined): string {
  if (ms == null) return 'text-muted-foreground'
  if (ms >= 30_000) return 'text-status-red'
  if (ms >= 5000) return 'text-status-amber'
  if (ms < 500) return 'text-status-green'
  return 'text-foreground'
}

/**
 * Cache-ROI tone — raw ÷ effective token ratio where higher is better
 * (more cache reuse per created token).
 *
 * Ladder: null → muted · ≥50× green · ≥10× foreground · else muted.
 *
 * @param value - ROI multiplier or null
 */
export function cacheRoiTone(value: number | null | undefined): string {
  if (value == null) return 'text-muted-foreground'
  if (value >= 50) return 'text-status-green'
  if (value >= 10) return 'text-foreground'
  return 'text-muted-foreground'
}

/**
 * Effective-token-volume tone — flags sessions/projects burning a lot of
 * effective tokens. Amber (not red) at the top because high volume is
 * notable, not necessarily wrong.
 *
 * Ladder: ≥10M amber · ≥1M foreground · else muted.
 *
 * @param value - Effective token count
 */
export function effectiveTokensTone(value: number): string {
  if (value >= 10_000_000) return 'text-status-amber'
  if (value >= 1_000_000) return 'text-foreground'
  return 'text-muted-foreground'
}

/**
 * Prompt-size tone — per-prompt input token count where bigger is worse
 * (a bloated prompt is a silent cost/latency killer).
 *
 * Ladder: null → muted · ≥10k red · ≥2k amber · ≥500 foreground · else
 * green.
 *
 * @param value - Prompt size in input tokens, or null
 */
export function promptSizeTone(value: number | null | undefined): string {
  if (value == null) return 'text-muted-foreground'
  if (value >= 10_000) return 'text-status-red'
  if (value >= 2000) return 'text-status-amber'
  if (value >= 500) return 'text-foreground'
  return 'text-status-green'
}
