import type { ReactElement, ReactNode } from 'react'
import { RefreshIntervalsContextProvider } from '@/hooks/refresh-intervals-context'
import { useOpsConfig } from '@/hooks/useQueries'
import { REFRESH_BUCKET_DEFAULTS_MS } from '@/lib/schemas'

/**
 * Feeds the live refresh-interval buckets (from the server's ops-config) into
 * {@link RefreshIntervalsContextProvider}, so every polling hook built with
 * `hookFor` reschedules at the operator-configured cadence (issue #339).
 *
 * One query, one subscription — every hook reads the resolved value
 * synchronously from context rather than each opening its own observer. Until
 * the query resolves it falls back to the core defaults (which equal the old
 * hardcoded literals), and on a config save the `['opsConfig']` invalidation
 * re-renders this provider so the new cadences take effect live.
 *
 * Mounted inside `QueryClientProvider` (it uses a query) and wrapping the
 * router so all routes are within its context.
 */
export function RefreshIntervalsProvider(props: {
  children: ReactNode
}): ReactElement {
  const { data } = useOpsConfig()
  const intervals = data?.refreshBuckets ?? REFRESH_BUCKET_DEFAULTS_MS
  return (
    <RefreshIntervalsContextProvider value={intervals}>
      {props.children}
    </RefreshIntervalsContextProvider>
  )
}
