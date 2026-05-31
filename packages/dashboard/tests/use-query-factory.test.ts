import { describe, expect, mock, test } from 'bun:test'

interface CapturedOpts {
  queryKey: readonly unknown[]
  queryFn: () => unknown
  staleTime?: number
  refetchInterval?: number
}

let lastOpts: CapturedOpts | null = null

// NOTE: mock.module is GLOBAL across the whole `bun test` run, so this mock
// must export EVERY value `@tanstack/react-query` symbol that any
// transitively-imported module reads — not just the ones this file uses.
// `useQueries.ts` imports useMutation + useQueryClient alongside useQuery, so
// a test that transitively loads it (e.g. card-registry.test.ts → the card
// components → useQueries) would otherwise fail to resolve those named
// exports. hookFor itself only uses useQuery; the other two are inert stubs.
mock.module('@tanstack/react-query', () => ({
  useQuery: (opts: CapturedOpts) => {
    lastOpts = opts
    return { data: undefined, isLoading: true, isError: false, error: null }
  },
  useMutation: () => ({
    mutate: () => {},
    mutateAsync: async () => undefined,
    isPending: false,
    isError: false,
    error: null,
  }),
  useQueryClient: () => ({
    invalidateQueries: () => {},
    setQueryData: () => {},
    getQueryData: () => undefined,
  }),
}))

// hookFor now resolves a refetchInterval BUCKET → ms via useRefreshIntervals
// (issue #339). These tests call hooks directly (not inside a render), so stub
// the context hook to return the default bucket→ms map without touching React.
mock.module('../src/hooks/refresh-intervals-context', () => ({
  useRefreshIntervals: () => ({
    realtime: 2_000,
    live: 5_000,
    lists: 10_000,
    dashboards: 30_000,
    usage: 300_000,
  }),
}))

const { hookFor } = await import('../src/hooks/use-query-factory')

function reset(): void {
  lastOpts = null
}

describe('hookFor', () => {
  test('builds queryKey from string prefix and forwarded args', () => {
    reset()
    const useTokenUsage = hookFor({
      queryKey: 'tokenUsage',
      queryFn: async (_range: string) => ({ days: [] }),
      staleTime: 60_000,
    })
    useTokenUsage('30d')
    expect(lastOpts).not.toBeNull()
    expect(lastOpts?.queryKey).toEqual(['tokenUsage', '30d'])
  })

  test('forwards staleTime including 0', () => {
    reset()
    const useCcSettings = hookFor({
      queryKey: 'ccSettings',
      queryFn: async () => ({ settings: {} }),
      staleTime: 0,
    })
    useCcSettings()
    expect(lastOpts?.staleTime).toBe(0)
  })

  test('resolves a refetchInterval bucket to its configured ms', () => {
    reset()
    const useLiveSessions = hookFor({
      queryKey: 'liveSessions',
      queryFn: async () => ({ sessions: [] }),
      refetchInterval: 'live',
    })
    useLiveSessions()
    // 'live' resolves to 5_000 ms from the (stubbed) refresh-interval map.
    expect(lastOpts?.refetchInterval).toBe(5_000)
  })

  test('omits staleTime and refetchInterval when not provided', () => {
    reset()
    const useSessionDetails = hookFor({
      queryKey: 'session',
      queryFn: async (_id: string) => ({ id: _id }),
    })
    useSessionDetails('abc')
    expect(lastOpts?.staleTime).toBeUndefined()
    expect(lastOpts?.refetchInterval).toBeUndefined()
  })

  test('queryFn invokes the supplied apiFn with the same args', async () => {
    reset()
    const apiFn = mock(
      async (q: { range: string }, opts?: { limit?: number }) => ({
        rows: [],
        echoed: { q, opts },
      }),
    )
    const useTokensSessions = hookFor({
      queryKey: 'tokensSessions',
      queryFn: apiFn,
      staleTime: 60_000,
    })
    useTokensSessions({ range: '30d' }, { limit: 10 })
    expect(lastOpts?.queryKey).toEqual([
      'tokensSessions',
      { range: '30d' },
      { limit: 10 },
    ])
    await lastOpts?.queryFn()
    expect(apiFn).toHaveBeenCalledWith({ range: '30d' }, { limit: 10 })
  })

  test('zero-arg hook produces single-element queryKey', () => {
    reset()
    const useHealth = hookFor({
      queryKey: 'health',
      queryFn: async () => ({ ok: true }),
      refetchInterval: 'dashboards',
    })
    useHealth()
    expect(lastOpts?.queryKey).toEqual(['health'])
  })

  test('multi-arg hook spreads all args into queryKey', () => {
    reset()
    const useTokensSessions = hookFor({
      queryKey: 'tokensSessions',
      queryFn: async (
        _q: { range: string },
        _opts?: { limit?: number },
      ) => ({ rows: [] }),
      staleTime: 60_000,
    })
    useTokensSessions({ range: '7d' }, { limit: 20 })
    expect(lastOpts?.queryKey).toEqual([
      'tokensSessions',
      { range: '7d' },
      { limit: 20 },
    ])
  })
})
