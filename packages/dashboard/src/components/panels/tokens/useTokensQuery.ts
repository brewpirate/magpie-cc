import { usePageContext } from '@/components/pages/PageContext'
import type { TokensQuery } from '@/lib/api'
import { toStandardRange } from '@/lib/schemas'

/**
 * Builds the {@link TokensQuery} the Tokens-page cards' hooks expect, sourced
 * entirely from {@link usePageContext}. This is the Tokens-route equivalent of
 * a card reading `range` straight from page context (#338): instead of the
 * `/tokens` route hand-threading a `query` prop into every panel, each panel
 * calls this hook and gets the resolved window query built from the page's
 * shared inputs.
 *
 * Resolution rules, mirroring the route's old `searchToQuery`:
 * - A custom `[from, to]` window (`context.window`) wins over the named
 *   `range`. The two are mutually exclusive in {@link TokensQuery}'s union, so
 *   we never emit both.
 * - The `cwd` filter is threaded into whichever window shape applies (when set).
 * - The `account` facet maps to the query's `account_id` field and is additive
 *   to the window selection (issue #306, Phase 4) (when set).
 * - `range` is narrowed through {@link toStandardRange} because `TokensQuery`'s
 *   range enum excludes `'all'`, while the unified `PageInputs.range` allows it.
 *
 * Context fields are now definite-nullable (`null` when absent, never
 * `undefined`), so each is tested with `!== null` and spread in conditionally
 * rather than set on the object: the emitted key set matches the old route
 * behaviour exactly (the API client serialises present keys; an explicit
 * `undefined`/`null` would still be a present key on the object).
 */
export function useTokensQuery(): TokensQuery {
  const { range, window, cwd, account } = usePageContext()

  // A custom from/to window takes precedence over the named range — the page
  // is showing an explicit span the operator picked, not a preset.
  if (window !== null) {
    return {
      from: window.from,
      to: window.to,
      ...(cwd !== null ? { cwd } : {}),
      ...(account !== null ? { account_id: account } : {}),
    }
  }

  return {
    range: toStandardRange(range),
    ...(cwd !== null ? { cwd } : {}),
    ...(account !== null ? { account_id: account } : {}),
  }
}
