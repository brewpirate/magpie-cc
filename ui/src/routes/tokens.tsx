import { createFileRoute } from '@tanstack/react-router'
import {
  TokensPage,
  type TokensPageSearch,
} from '@/components/panels/TokensPage'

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
