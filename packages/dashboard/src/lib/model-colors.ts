/**
 * Maps model-family name patterns to stable brand colors so Opus / Sonnet /
 * Haiku keep the same hue across every chart, rather than getting an arbitrary
 * palette slot per chart. First matching pattern wins.
 */
const MODEL_COLOR_HINT: Array<{ match: RegExp; color: string }> = [
  { match: /opus/i, color: 'var(--primary)' },
  { match: /sonnet/i, color: 'var(--color-status-green)' },
  { match: /haiku/i, color: 'var(--color-status-amber)' },
  { match: /unknown|null/i, color: 'var(--muted-foreground)' },
]

/**
 * Palette cycled through for models that don't match any
 * {@link MODEL_COLOR_HINT} family, so unknown models still get distinct,
 * stable colors.
 */
const FALLBACK_PALETTE = [
  'var(--accent)',
  'var(--color-status-cyan)',
  'var(--color-status-orange)',
  'var(--secondary)',
]

/**
 * Resolves the chart color for a model name: a family hint if the name matches
 * one of {@link MODEL_COLOR_HINT}, otherwise a {@link FALLBACK_PALETTE} entry
 * chosen round-robin by index so adjacent slices stay visually distinct.
 *
 * Shared by the projects-page `ProjectModelsCard` and the tokens-page
 * `TokensByModel` donut so the two charts assign the same hue to the same
 * model — the knowledge is "which color means which model family", which must
 * stay identical across charts and so lives in exactly one place.
 *
 * @param name - The model name to color (e.g. `claude-opus-4-1`).
 * @param fallbackIndex - Position used to pick a palette entry when no family
 *   pattern matches; callers pass the model's index in the rendered list.
 */
export function modelColor(name: string, fallbackIndex: number): string {
  const hint = MODEL_COLOR_HINT.find((candidate) => candidate.match.test(name))
  if (hint) return hint.color
  return FALLBACK_PALETTE[fallbackIndex % FALLBACK_PALETTE.length]
}
