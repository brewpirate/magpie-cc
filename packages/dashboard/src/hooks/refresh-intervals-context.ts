import { createContext, type Provider, useContext } from 'react'
import { REFRESH_BUCKET_DEFAULTS_MS, type RefreshBucket } from '@/lib/schemas'

/**
 * Resolved poll cadence (ms) per refresh bucket — the value the polling hooks
 * read for their `refetchInterval`. Provided by {@link RefreshIntervalsProvider}
 * from the server's ops-config (issue #339).
 */
export type RefreshIntervals = Record<RefreshBucket, number>

/**
 * Refresh-interval context. The default value is the core bucket defaults
 * (which equal the literals the hooks used before #339), so a hook resolves a
 * sensible cadence before the ops-config query loads AND when rendered outside
 * any provider (e.g. unit tests) — no behaviour change until an operator edits
 * a value.
 *
 * This module deliberately imports nothing from the query layer so
 * `use-query-factory` can consume it without a circular import; the provider
 * that fills it from the server lives in `RefreshIntervalsProvider.tsx`.
 */
const RefreshIntervalsContext = createContext<RefreshIntervals>(
  REFRESH_BUCKET_DEFAULTS_MS,
)

/** Provider for {@link RefreshIntervalsContext}; wired up in `RefreshIntervalsProvider.tsx`. */
export const RefreshIntervalsContextProvider: Provider<RefreshIntervals> =
  RefreshIntervalsContext.Provider

/** Read the resolved per-bucket poll cadences from context. */
export function useRefreshIntervals(): RefreshIntervals {
  return useContext(RefreshIntervalsContext)
}
