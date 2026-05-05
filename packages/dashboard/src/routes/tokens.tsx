import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import { CacheLeveragePanel } from '@/components/panels/tokens/CacheLeveragePanel'
import { EffectiveVsRawPanel } from '@/components/panels/tokens/EffectiveVsRawPanel'
import { ModelMixCard } from '@/components/panels/tokens/ModelMixCard'
import { ModelRadarCard } from '@/components/panels/tokens/ModelRadarCard'
import { PromptCostScatterCard } from '@/components/panels/tokens/PromptCostScatterCard'
import { PromptDistributionChart } from '@/components/panels/tokens/PromptDistributionChart'
import { TokensByModel } from '@/components/panels/tokens/TokensByModel'
import { TokensByProject } from '@/components/panels/tokens/TokensByProject'
import { TokensKpiStrip } from '@/components/panels/tokens/TokensKpiStrip'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { TokensTreemapCard } from '@/components/panels/tokens/TokensTreemapCard'
import { TopSessionsTable } from '@/components/panels/tokens/TopSessionsTable'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import type { TokensQuery } from '@/lib/api'

interface TokensPageSearch {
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

export const Route = createFileRoute('/tokens')({
  component: TokensPage,
  validateSearch: (search: Record<string, unknown>): TokensPageSearch => {
    const out: TokensPageSearch = {}
    const range = search.range
    if (
      range === 'today' ||
      range === '24h' ||
      range === '7d' ||
      range === '30d'
    ) {
      out.range = range
    }
    if (typeof search.from === 'string') out.from = search.from
    if (typeof search.to === 'string') out.to = search.to
    if (typeof search.cwd === 'string') out.cwd = search.cwd
    return out
  },
})

function TokensPage() {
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
          windows source per-prompt OTEL events; daily windows use session
          totals through end of yesterday — switch to 7d or 24h to see today's
          in-progress activity.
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
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ModelMixCard range={'range' in query ? query.range : '7d'} />
        <ModelRadarCard range={'range' in query ? query.range : '7d'} />
      </div>
      <PromptCostScatterCard query={query} />
      <TokensTreemapCard query={query} />
    </div>
  )
}
