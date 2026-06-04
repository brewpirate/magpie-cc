/** Shared color config for session outcome stacked bar charts. */
export const OUTCOME_CHART_CONFIG = {
  ok: { label: 'OK', color: 'var(--color-status-green)' },
  unfinished: { label: 'Unfinished', color: 'var(--muted-foreground)' },
  truncated: { label: 'Truncated', color: 'var(--color-status-orange)' },
  rate_limited: { label: 'Rate limited', color: 'var(--color-status-amber)' },
  errored: { label: 'Errored', color: 'var(--color-status-red)' },
} as const

/**
 * Config for the session detail timeline chart. Covers both `counts` and
 * `tokens` modes — same chart container, different `<Bar dataKey>`. Required
 * by `<ChartContainer>` so `<ChartTooltipContent>` can resolve labels and
 * theme tokens (the previous unwrapped usage threw
 * `useChart must be used within <ChartContainer />` on every render).
 */
export const SESSION_TIMELINE_CHART_CONFIG = {
  text: { label: 'Text', color: 'var(--primary)' },
  tool_use: { label: 'Tool use', color: 'var(--secondary)' },
  errors: { label: 'Errors', color: 'var(--color-status-red)' },
  side: { label: 'Side', color: 'var(--muted)' },
  in_tokens: { label: 'Input', color: 'var(--primary)' },
  out_tokens: { label: 'Output', color: 'var(--color-status-green)' },
  cache_create: { label: 'Cache create', color: 'var(--color-status-amber)' },
} as const

/**
 * Fixed stacking order of outcome categories in the outcome stacked-bar
 * charts (clean at the base, progressively worse upward) so the bar segments
 * and legend stay in a stable best-to-worst sequence across renders. Shared
 * by SessionOutcomesCard and ProjectTimeline (which both fold totals and
 * render legends in this order) and by the shared {@link OutcomesBarChart}.
 */
export const OUTCOME_ORDER = [
  'ok',
  'unfinished',
  'truncated',
  'rate_limited',
  'errored',
] as const

/** CSS color values for outcome legend dots rendered outside a ChartContainer. */
export const OUTCOME_LEGEND_COLORS: Record<string, string> = {
  ok: 'var(--color-status-green)',
  unfinished: 'var(--muted-foreground)',
  truncated: 'var(--color-status-orange)',
  rate_limited: 'var(--color-status-amber)',
  errored: 'var(--color-status-red)',
}

/**
 * Human-facing label per outcome code, keyed by the snake_case wire value in
 * {@link OUTCOME_ORDER}. Shared so the legend rows and tooltips in
 * SessionOutcomesCard, ProjectTimeline, and CostByOutcomeCard render identical
 * display text — all three previously declared a byte-for-byte copy of this
 * map. The knowledge ("how each outcome code reads to a human") must change
 * together across every outcome chart, so it lives here exactly once.
 */
export const OUTCOME_LABEL: Record<(typeof OUTCOME_ORDER)[number], string> = {
  ok: 'OK',
  unfinished: 'Unfinished',
  truncated: 'Truncated',
  rate_limited: 'Rate limited',
  errored: 'Errored',
}

/** Per-outcome session totals plus the grand total across all outcomes. */
export interface OutcomeTotals {
  /** Sum of sessions per outcome code, keyed by {@link OUTCOME_ORDER}. */
  totals: Record<(typeof OUTCOME_ORDER)[number], number>
  /** Sum across every outcome — the total session count in the range. */
  totalSessions: number
}

/**
 * One day's outcome row: at minimum the per-outcome session counts. Both the
 * core `OutcomeDay` schema and the projects-page timeline rows satisfy this
 * shape, so {@link foldOutcomeTotals} accepts either without importing a
 * concrete response type.
 */
type OutcomeCountsRow = Partial<Record<(typeof OUTCOME_ORDER)[number], number>>

/**
 * Folds a list of per-day outcome rows into per-outcome totals plus the grand
 * total. This is the data-shaping knowledge ("sum each outcome column across
 * the days, then sum those") that SessionOutcomesCard ran twice (body +
 * chrome) and ProjectTimeline ran once — three copies of the same reduce. The
 * derived totals drive the legend, the subtitle, and the success-rate
 * headline, so they must stay identical across every outcome surface.
 *
 * @param daily - Per-day rows; missing outcome keys count as zero
 * @returns Per-outcome totals and the summed session count
 */
export function foldOutcomeTotals(
  daily: readonly OutcomeCountsRow[],
): OutcomeTotals {
  const totals = OUTCOME_ORDER.reduce(
    (accumulator, key) => {
      accumulator[key] = daily.reduce(
        (sum, dailyRow) => sum + (dailyRow[key] ?? 0),
        0,
      )
      return accumulator
    },
    {} as Record<(typeof OUTCOME_ORDER)[number], number>,
  )
  const totalSessions = OUTCOME_ORDER.reduce((sum, key) => sum + totals[key], 0)
  return { totals, totalSessions }
}
