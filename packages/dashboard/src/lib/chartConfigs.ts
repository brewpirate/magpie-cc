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
