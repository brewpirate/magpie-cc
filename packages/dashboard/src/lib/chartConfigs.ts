import type { ChartConfig } from '@/components/ui/Chart'

/** Shared color config for session outcome stacked bar charts. */
export const OUTCOME_CHART_CONFIG = {
  ok: { label: 'OK', color: 'var(--color-status-green)' },
  unfinished: { label: 'Unfinished', color: 'var(--muted-foreground)' },
  truncated: { label: 'Truncated', color: 'var(--color-status-orange)' },
  rate_limited: { label: 'Rate limited', color: 'var(--color-status-amber)' },
  errored: { label: 'Errored', color: 'var(--color-status-red)' },
} satisfies ChartConfig

/** Shared color config for token usage charts (input/output/cache). */
export const TOKEN_CHART_CONFIG = {
  input: { label: 'Input', color: 'var(--primary)' },
  output: { label: 'Output', color: 'var(--secondary)' },
  cacheRead: { label: 'Cache Read', color: 'var(--accent)' },
  cacheCreate: { label: 'Cache Create', color: 'var(--color-status-green)' },
} satisfies ChartConfig

/** CSS color values for outcome legend dots rendered outside a ChartContainer. */
export const OUTCOME_LEGEND_COLORS: Record<string, string> = {
  ok: 'var(--color-status-green)',
  unfinished: 'var(--muted-foreground)',
  truncated: 'var(--color-status-orange)',
  rate_limited: 'var(--color-status-amber)',
  errored: 'var(--color-status-red)',
}
