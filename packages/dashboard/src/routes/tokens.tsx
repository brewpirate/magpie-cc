import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import type React from 'react'
import { useEffect } from 'react'
import { AccountFilterSelect } from '@/components/layout/AccountFilterSelect'
import { MagpieCardGrid } from '@/components/magpie/MagpieCardGrid'
import { useManifestState } from '@/hooks/useManifestState'
import type { StandardRange } from '@/lib/schemas'
import { CacheLeveragePanel } from '@/components/panels/tokens/CacheLeveragePanel'
import { CompactionCliffPanel } from '@/components/panels/tokens/CompactionCliffPanel'
import { CostByOutcomePanel } from '@/components/panels/tokens/CostByOutcomePanel'
import { EffectiveVsRawPanel } from '@/components/panels/tokens/EffectiveVsRawPanel'
import { NestedTreemapCard } from '@/components/panels/tokens/NestedTreemapCard'
import { PromptDistributionChart } from '@/components/panels/tokens/PromptDistributionChart'
import { TokensByModel } from '@/components/panels/tokens/TokensByModel'
import { TokensByProject } from '@/components/panels/tokens/TokensByProject'
import { TokensByToolPanel } from '@/components/panels/tokens/TokensByToolPanel'
import { TokensKpiStrip } from '@/components/panels/tokens/TokensKpiStrip'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { TopSessionsTable } from '@/components/panels/tokens/TopSessionsTable'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import type { TokensQuery } from '@/lib/api'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'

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
 * panels and API expect. A custom from/to pair takes precedence over a named
 * range; the optional cwd filter is threaded through either way. Defaults to a
 * 7-day window when no range is present.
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
 * Empty default manifest shared by every Magpie section on `/tokens`.
 * Each migrated panel declares its own `defaultColSpan` so the grid
 * renders them in JSX order with declared spans until the user
 * mutates something via the chrome controls. Mirrors the `/` route's
 * `EMPTY_DEFAULT_MANIFEST` constant.
 */
const TOKENS_EMPTY_DEFAULT_MANIFEST = [] as const

/**
 * Renders the /tokens screen: the token-usage analytics dashboard (KPIs,
 * timeline, cache leverage, cost-by-outcome, per-model/project/tool breakdowns)
 * over a tunable time window. Keeps the active preset range in shared
 * localStorage so other pages stay in sync, while custom from/to windows remain
 * page-local.
 */
function TokensPage(): React.ReactElement {
  const search = useSearch({ from: '/tokens' }) as TokensPageSearch
  const navigate = useNavigate({ from: '/tokens' })
  const query = searchToQuery(search)

  // Per-section manifest state for the Magpie-migrated grids on this
  // page. Each section gets its own localStorage key (`tokens-<slug>`)
  // so a user's per-section layout doesn't bleed across sections.
  const [cacheManifest, setCacheManifest] = useManifestState({
    storageKey: 'tokens-cache',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })
  const [pressureManifest, setPressureManifest] = useManifestState({
    storageKey: 'tokens-pressure',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })
  const [breakdownManifest, setBreakdownManifest] = useManifestState({
    storageKey: 'tokens-breakdown',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })
  // Each of the remaining migrated panels claims a full row, so its
  // grid section holds exactly one card. Keeping per-section manifest
  // state means the user's chrome state (collapsed / hidden) survives
  // reloads independently of the other sections on this page.
  const [treemapManifest, setTreemapManifest] = useManifestState({
    storageKey: 'tokens-treemap',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })
  const [byToolManifest, setByToolManifest] = useManifestState({
    storageKey: 'tokens-by-tool',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })
  const [topSessionsManifest, setTopSessionsManifest] = useManifestState({
    storageKey: 'tokens-top-sessions',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })
  const [promptDistManifest, setPromptDistManifest] = useManifestState({
    storageKey: 'tokens-prompt-distribution',
    defaultManifest: TOKENS_EMPTY_DEFAULT_MANIFEST,
  })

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

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-semibold text-foreground text-lg">Tokens</h2>
        <p className="text-muted-foreground text-xs">
          Token usage, cost, and burn rate over a tunable window. Sub-day
          windows source per-prompt OTEL events; longer windows roll up at
          session end — totals across the boundary won't match exactly.
        </p>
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

      <TokensKpiStrip query={query} />
      <TokensTimeline id="tokens-timeline-page" query={query} />
      <MagpieCardGrid
        manifest={cacheManifest}
        onManifestChange={setCacheManifest}
      >
        <CacheLeveragePanel id="cache-leverage" query={query} />
        <EffectiveVsRawPanel id="effective-vs-raw" query={query} />
      </MagpieCardGrid>
      <MagpieCardGrid
        manifest={pressureManifest}
        onManifestChange={setPressureManifest}
      >
        <CompactionCliffPanel id="compaction-cliff" query={query} />
        <CostByOutcomePanel id="cost-by-outcome" query={query} />
      </MagpieCardGrid>
      <MagpieCardGrid
        manifest={breakdownManifest}
        onManifestChange={setBreakdownManifest}
      >
        <TokensByModel id="tokens-by-model" query={query} />
        {/* by-project ignores the cwd filter on the server (a one-row response
            would be useless), so we hide the panel rather than render misleading
            unfiltered data alongside everything else. */}
        {!search.cwd && (
          <TokensByProject
            id="tokens-by-project"
            query={query}
            onSelectCwd={(cwd: string) =>
              navigate({ search: { ...search, cwd } })
            }
          />
        )}
      </MagpieCardGrid>
      <MagpieCardGrid
        manifest={treemapManifest}
        onManifestChange={setTreemapManifest}
      >
        <NestedTreemapCard
          id="tokens-treemap"
          query={query}
          onSelectCwd={(cwd: string) =>
            navigate({ search: { ...search, cwd } })
          }
        />
      </MagpieCardGrid>
      <MagpieCardGrid
        manifest={topSessionsManifest}
        onManifestChange={setTopSessionsManifest}
      >
        <TopSessionsTable id="tokens-top-sessions" query={query} />
      </MagpieCardGrid>
      <MagpieCardGrid
        manifest={byToolManifest}
        onManifestChange={setByToolManifest}
      >
        <TokensByToolPanel id="tokens-by-tool" query={query} />
      </MagpieCardGrid>
      <MagpieCardGrid
        manifest={promptDistManifest}
        onManifestChange={setPromptDistManifest}
      >
        <PromptDistributionChart
          id="tokens-prompt-distribution"
          query={query}
        />
      </MagpieCardGrid>
    </div>
  )
}
