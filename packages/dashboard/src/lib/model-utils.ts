/**
 * Returns a short display label for a Claude model ID.
 * Named models (opus/sonnet/haiku) get their family name; others get the
 * last two hyphen-separated segments so "claude-3-5-sonnet-20241022" →
 * "Sonnet" and an unknown model "foo-bar-baz-1" → "baz-1".
 */
export function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model.split('-').slice(-2).join('-')
}
