/**
 * Percentage-point drop of today's cache hit-rate vs the trailing median at
 * which the regression is classed `alert` (the more severe band).
 */
export const CACHE_REGRESSION_ALERT_PP = -20

/**
 * Percentage-point drop at which the regression is classed `warn` (the milder
 * band). A drop between this and {@link CACHE_REGRESSION_ALERT_PP} is `warn`.
 */
export const CACHE_REGRESSION_WARN_PP = -10

/**
 * Severity band for a cache hit-rate regression: `ok` (no meaningful drop),
 * `warn` (drop past {@link CACHE_REGRESSION_WARN_PP}), `alert` (drop past
 * {@link CACHE_REGRESSION_ALERT_PP}).
 */
export type CacheRegressionSeverity = 'ok' | 'warn' | 'alert'

/**
 * Outcome of comparing today's cache hit-rate against its trailing median.
 * `median` and `deltaPp` are surfaced so callers can render the magnitude
 * (e.g. "down 12.3pp vs recent median") without recomputing.
 */
export interface CacheRegression {
  /** Trailing-median hit-rate (0..1), excluding today. */
  median: number
  /** `(todayRate - median) * 100`, i.e. the change in percentage points. */
  deltaPp: number
  /** Band {@link deltaPp} falls into, per the threshold constants. */
  severity: CacheRegressionSeverity
}

/**
 * Classifies a cache hit-rate regression by comparing today's rate against the
 * median of the trailing days. The single source of truth for the median +
 * threshold logic that the alerts feed and the cache-regression endpoint both
 * consume (previously duplicated, with the thresholds drifting between copies).
 *
 * `trailingRates` should already exclude today and low-sample days; order does
 * not matter (sorted internally). An empty array yields `median: 0`, so a day
 * with no trailing history reads as `ok`.
 *
 * @param trailingRates - Prior days' hit-rates (0..1), today excluded
 * @param todayRate - Today's hit-rate (0..1)
 */
export function classifyCacheRegression(
  trailingRates: readonly number[],
  todayRate: number,
): CacheRegression {
  const sorted = [...trailingRates].sort((first, second) => first - second)
  const median =
    sorted.length > 0 ? (sorted[Math.floor(sorted.length / 2)] ?? 0) : 0
  const deltaPp = (todayRate - median) * 100

  let severity: CacheRegressionSeverity = 'ok'
  if (deltaPp <= CACHE_REGRESSION_ALERT_PP) severity = 'alert'
  else if (deltaPp <= CACHE_REGRESSION_WARN_PP) severity = 'warn'

  return { median, deltaPp, severity }
}
