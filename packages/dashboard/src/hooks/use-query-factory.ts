import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { RefreshBucket } from '@/lib/schemas'
import { useRefreshIntervals } from './refresh-intervals-context'

/**
 * Options for {@link hookFor}. The hook's call-args type (`TArgs`) and
 * resolved data type (`TResult`) are inferred from `queryFn`, so call sites
 * preserve full type safety without manual annotations.
 */
export interface HookForOpts<TArgs extends readonly unknown[], TResult> {
  /**
   * Stable string prefix for the TanStack queryKey. The hook appends each
   * call-arg after this prefix, so a hook built with `queryKey: 'tokenUsage'`
   * called as `useTokenUsage('30d')` produces `['tokenUsage', '30d']`.
   */
  queryKey: string
  /**
   * The api function the hook wraps. Its parameter list defines the hook's
   * own parameter list verbatim; its resolved type defines the hook's data.
   */
  queryFn: (...args: TArgs) => Promise<TResult>
  staleTime?: number
  /**
   * Poll cadence expressed as a refresh-interval BUCKET (issue #339) rather
   * than a hardcoded millisecond literal. The bucket is resolved to its
   * operator-configured ms value from {@link useRefreshIntervals} at render
   * time, so a saved cadence change takes effect live. Omit for hooks that
   * don't poll.
   */
  refetchInterval?: RefreshBucket
}

/**
 * Build a TanStack Query hook from an api function. Eliminates the
 * `useQuery({ queryKey, queryFn, staleTime })` boilerplate for hooks that
 * have no extra logic. Hooks needing `enabled`, `select`, or callbacks
 * should stay as explicit `useQuery` calls.
 *
 * Cache-key shape: `[opts.queryKey, ...callArgs]`. Pass `undefined`
 * arguments through positionally if you need to preserve a fixed key length
 * across optional parameters.
 */
export function hookFor<TArgs extends readonly unknown[], TResult>(
  opts: HookForOpts<TArgs, TResult>,
): (...args: TArgs) => UseQueryResult<TResult, Error> {
  const { queryKey, queryFn, staleTime, refetchInterval } = opts
  return (...args: TArgs) => {
    // Resolve the bucket → ms at render time so an operator's saved cadence
    // change reschedules this query live (the context re-renders on save).
    const intervals = useRefreshIntervals()
    const resolvedRefetchIntervalMs = refetchInterval
      ? intervals[refetchInterval]
      : undefined
    return useQuery({
      queryKey: [queryKey, ...args],
      queryFn: () => queryFn(...args),
      staleTime,
      refetchInterval: resolvedRefetchIntervalMs,
    })
  }
}
