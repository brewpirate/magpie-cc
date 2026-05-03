import { useNavigate, useSearch } from '@tanstack/react-router'
import type { TokensQuery } from '@/lib/api'
import { CacheLeveragePanel } from './tokens/CacheLeveragePanel'
import { EffectiveVsRawPanel } from './tokens/EffectiveVsRawPanel'
import { PromptDistributionChart } from './tokens/PromptDistributionChart'
import { TokensByModel } from './tokens/TokensByModel'
import { TokensByProject } from './tokens/TokensByProject'
import { TokensKpiStrip } from './tokens/TokensKpiStrip'
import { TokensTimeline } from './tokens/TokensTimeline'
import { TopSessionsTable } from './tokens/TopSessionsTable'
import { WindowControlBar } from './tokens/WindowControlBar'

export interface TokensPageSearch {
  range?: 'today' | '24h' | '7d' | '30d'
  from?: string
  to?: string
  cwd?: string
}

function searchToQuery(s: TokensPageSearch): TokensQuery {
  if (s.from && s.to) {
    return s.cwd
      ? { from: s.from, to: s.to, cwd: s.cwd }
      : { from: s.from, to: s.to }
  }
  const range = s.range ?? '7d'
  return s.cwd ? { range, cwd: s.cwd } : { range }
}

export function TokensPage() {
  const search = useSearch({ from: '/tokens' }) as TokensPageSearch
  const navigate = useNavigate({ from: '/tokens' })
  const query = searchToQuery(search)

  const setQuery = (next: TokensQuery) => {
    const nextSearch: TokensPageSearch = {}
    if ('range' in next) nextSearch.range = next.range
    else {
      nextSearch.from = next.from
      nextSearch.to = next.to
    }
    if (next.cwd) nextSearch.cwd = next.cwd
    navigate({ search: nextSearch })
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-semibold text-lg text-text">Tokens</h2>
        <p className="text-text-dim text-xs">
          Token usage, cost, and burn rate over a tunable window. Sub-day
          windows source per-prompt OTEL events; longer windows roll up at
          session end — totals across the boundary won't match exactly.
        </p>
      </div>

      <WindowControlBar
        value={query}
        onChange={setQuery}
        cwdFilter={search.cwd}
        onClearCwd={() => {
          const { cwd: _drop, ...rest } = search
          navigate({ search: rest })
        }}
      />

      <TokensKpiStrip query={query} />
      <TokensTimeline query={query} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CacheLeveragePanel query={query} />
        <EffectiveVsRawPanel query={query} />
      </div>
      <div
        className={`grid grid-cols-1 ${search.cwd ? '' : 'lg:grid-cols-2'} gap-4`}
      >
        <TokensByModel query={query} />
        {/* by-project ignores the cwd filter on the server (a one-row response
            would be useless), so we hide the panel rather than render misleading
            unfiltered data alongside everything else. */}
        {!search.cwd && (
          <TokensByProject
            query={query}
            onSelectCwd={(cwd) => navigate({ search: { ...search, cwd } })}
          />
        )}
      </div>
      <TopSessionsTable query={query} />
      <PromptDistributionChart query={query} />
    </div>
  )
}
