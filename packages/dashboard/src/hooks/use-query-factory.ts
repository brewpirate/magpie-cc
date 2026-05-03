import { useQuery, type UseQueryResult } from '@tanstack/react-query'

/**
 * Options for {@link hookFor}. The hook's call-args type (`TArgs`) and
 * resolved data type (`TResult`) are inferred from `queryFn`, so call sites
 * preserve full type safety without manual annotations.
 */
export interface HookForOpts<
  TArgs extends readonly unknown[],
  TResult,
> {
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
  refetchInterval?: number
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
export function hookFor<
  TArgs extends readonly unknown[],
  TResult,
>(
  opts: HookForOpts<TArgs, TResult>,
): (...args: TArgs) => UseQueryResult<TResult, Error> {
  const { queryKey, queryFn, staleTime, refetchInterval } = opts
  return (...args: TArgs) =>
    useQuery({
      queryKey: [queryKey, ...args],
      queryFn: () => queryFn(...args),
      staleTime,
      refetchInterval,
    })
}
