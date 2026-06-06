import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import type React from 'react'
import { useEffect, useState } from 'react'
import { AccountFilterSelect } from '@/components/layout/AccountFilterSelect'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { useManifestState } from '@/hooks/useManifestState'
import type { TokensQuery } from '@/lib/api'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'
import type { StandardRange } from '@/lib/schemas'

/**
 * URL search-param shape for the /tokens route. Either a named `range` preset
 * or an explicit `from`/`to` window selects the time span; `cwd` optionally
 * scopes every panel to a single working directory.
 */
interface TokensPageSearch {
  range?: StandardRange
  from?: string
  to?: string
  cwd?: string
  /**
   * Account-facet filter (issue #306, Phase 4). When set, scopes every
   * panel on the page to sessions / events attributed to that account.
   */
  account?: string
}

/**
 * Translates the URL search params into the {@link TokensQuery} shape the
 * {@link WindowControlBar} reads and emits. A custom from/to pair takes
 * precedence over a named range; the optional cwd filter is threaded through
 * either way. Defaults to a 7-day window when no range is present. The cards
 * themselves no longer take this query — they read the page's inputs from
 * {@link PageProvider} context (see `useTokensQuery`); this builds only the
 * control-bar's value.
 */
function searchToQuery(search: TokensPageSearch): TokensQuery {
  // Account-facet param flows through every shape unchanged — it's
  // additive to the window selection, not a replacement.
  const accountId = search.account
  if (search.from && search.to) {
    const base = { from: search.from, to: search.to }
    return {
      ...base,
      ...(search.cwd ? { cwd: search.cwd } : {}),
      ...(accountId ? { account_id: accountId } : {}),
    }
  }
  const range = search.range ?? '7d'
  return {
    range,
    ...(search.cwd ? { cwd: search.cwd } : {}),
    ...(accountId ? { account_id: accountId } : {}),
  }
}

export const Route = createFileRoute('/tokens')({
  component: TokensPage,
  validateSearch: (search: Record<string, unknown>): TokensPageSearch => {
    const normalizedSearch: TokensPageSearch = {}
    const range = search.range
    if (
      range === 'today' ||
      range === '24h' ||
      range === '7d' ||
      range === '30d'
    ) {
      normalizedSearch.range = range
    }
    if (typeof search.from === 'string') normalizedSearch.from = search.from
    if (typeof search.to === 'string') normalizedSearch.to = search.to
    if (typeof search.cwd === 'string') normalizedSearch.cwd = search.cwd
    if (typeof search.account === 'string' && search.account.length > 0) {
      normalizedSearch.account = search.account
    }
    // No URL range and no custom window — pick up the user's last-selected
    // range from localStorage so other pages stay in sync.
    if (
      normalizedSearch.range == null &&
      normalizedSearch.from == null &&
      normalizedSearch.to == null
    ) {
      const persisted = getPersistedRange([
        'today',
        '24h',
        '7d',
        '30d',
      ] as const)
      if (persisted != null) normalizedSearch.range = persisted
    }
    return normalizedSearch
  },
})

/**
 * The default `/tokens` layout: every Tokens card in the registry, in the
 * order the route placed them before the card-library conversion (#338). Span
 * defaults come from each card's {@link CardDefinition}, so this manifest only
 * needs to carry the ids in order — {@link RegistryCardGrid} looks each id up
 * in `CARD_REGISTRY` to render it and `MagpieCardGrid` packs them into rows.
 *
 * Seeded (rather than left empty) so a first-time visitor sees the full,
 * intentionally-ordered Tokens page; `useManifestState` merges in any new
 * registry card appended here on a later visit, and persists the user's own
 * resize / hide / reorder edits over the top.
 */
const TOKENS_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'tokens-kpi-strip' },
  { id: 'tokens-burn-timeline' },
  { id: 'tokens-cache-leverage' },
  { id: 'tokens-effective-vs-raw' },
  { id: 'tokens-compaction-cliff' },
  { id: 'tokens-cost-by-outcome' },
  { id: 'tokens-by-model' },
  { id: 'tokens-by-project' },
  { id: 'tokens-treemap' },
  { id: 'tokens-top-sessions' },
  { id: 'tokens-by-tool' },
  { id: 'tokens-prompt-distribution' },
]

/**
 * Renders the /tokens screen: the token-usage analytics dashboard (KPIs,
 * timeline, cache leverage, cost-by-outcome, per-model/project/tool breakdowns)
 * over a tunable time window. Every panel is now a registry/library card
 * rendered through {@link RegistryCardGrid} with the full grid chrome (resize,
 * move, hide, drag-to-reorder in edit mode), exactly like the user-composed
 * `/pages/$pageId` route — the first route-conversion tracer (#338).
 *
 * The route stays the authority for the page's shared inputs (range / window /
 * cwd / account, owned via URL search params) and publishes them into
 * {@link PageProvider} context so the cards read them via `useTokensQuery` /
 * `usePageContext` instead of bespoke props. Keeps the active preset range in
 * shared localStorage so other pages stay in sync, while custom from/to windows
 * remain page-local.
 */
function TokensPage(): React.ReactElement {
  const search = useSearch({ from: '/tokens' }) as TokensPageSearch
  const navigate = useNavigate({ from: '/tokens' })
  const query = searchToQuery(search)

  // One persistent manifest for the whole Tokens grid (keyed `tokens-main`),
  // seeded from the default layout. Mirrors how `/` and `/pages` drive a single
  // registry grid off a manifest the user can resize / hide / reorder.
  const [manifest, setManifest] = useManifestState({
    storageKey: 'tokens-main',
    defaultManifest: TOKENS_DEFAULT_MANIFEST,
  })

  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible and surfaces resize / hide / drag affordances. Mirrors `/` and
  // `/pages`.
  const [isEditMode, setIsEditMode] = useState(false)

  // Mirror the active preset range into shared persistence. Custom from/to
  // windows are page-local and don't carry over to other pages.
  useEffect(() => {
    if ('range' in query) setPersistedRange(query.range)
  }, [query])

  const setQuery = (next: TokensQuery): void => {
    const nextSearch: TokensPageSearch = {}
    if ('range' in next) nextSearch.range = next.range
    else {
      nextSearch.from = next.from
      nextSearch.to = next.to
    }
    if (next.cwd) nextSearch.cwd = next.cwd
    // Preserve the account facet across range changes so the operator's
    // active filter isn't dropped when they switch windows. WindowControlBar
    // doesn't surface the account control itself.
    if (search.account) nextSearch.account = search.account
    navigate({ search: nextSearch })
  }

  // Issue #306, Phase 4. Account-facet setter routes through the page's
  // URL search params identically to /sessions — `undefined` removes the
  // filter cleanly.
  const setAccount = (nextAccount: string | undefined): void => {
    navigate({
      search: () => {
        const { account: _drop, ...rest } = search
        return nextAccount ? { ...rest, account: nextAccount } : rest
      },
    }).catch(() => {})
  }

  // cwd-drilldown setter the by-project / treemap cards call (via page
  // context) to narrow the whole page to one project.
  const selectCwd = (cwd: string): void => {
    navigate({ search: { ...search, cwd } }).catch(() => {})
  }

  // The PageProvider's window input is the custom from/to span, present only
  // when the operator picked a custom window (not a named preset).
  const customWindow =
    search.from && search.to ? { from: search.from, to: search.to } : undefined

  return (
    // PageProvider publishes the Tokens page's shared inputs into context so
    // the registry-driven cards below read them via useTokensQuery() /
    // usePageContext() instead of props (#338). The route stays the authority
    // (URL search + WindowControlBar); this is a read-only bridge.
    <PageProvider
      range={search.range ?? '7d'}
      window={customWindow}
      cwd={search.cwd}
      account={search.account}
      onSelectCwd={selectCwd}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold text-foreground text-lg">Tokens</h2>
            <p className="text-muted-foreground text-xs">
              Token usage, cost, and burn rate over a tunable window. Sub-day
              windows source per-prompt OTEL events; longer windows roll up at
              session end — totals across the boundary won't match exactly.
            </p>
          </div>
          {/* Layout-edit toggle, mirroring `/` and `/pages`. In edit mode every
              card pins its chrome and shows resize / hide / move / drag. */}
          <button
            type="button"
            onClick={(): void => setIsEditMode((previous) => !previous)}
            aria-pressed={isEditMode}
            className="shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
          >
            {isEditMode ? 'Done' : 'Edit layout'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <WindowControlBar
            value={query}
            onChange={setQuery}
            cwdFilter={search.cwd}
            onClearCwd={(): void => {
              const { cwd: _drop, ...rest } = search
              navigate({ search: rest })
            }}
          />
          <AccountFilterSelect value={search.account} onChange={setAccount} />
        </div>

        <RegistryCardGrid
          manifest={manifest}
          onManifestChange={setManifest}
          isEditMode={isEditMode}
        />
      </div>
    </PageProvider>
  )
}
