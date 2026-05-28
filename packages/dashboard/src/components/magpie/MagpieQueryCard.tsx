import type { UseQueryResult } from '@tanstack/react-query'
import type React from 'react'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { ErrorState } from './ErrorState'

/**
 * Props for {@link MagpieQueryCard}. The `query` is a TanStack
 * {@link UseQueryResult} (typically built via the `hookFor` factory in
 * `hooks/use-query-factory.ts` or a hand-written `useQuery` call); the
 * primitive renders the right lifecycle slot — loading, error, empty,
 * or content — based on the result's flags, narrowing `data` to
 * `NonNullable<T>` before invoking `children`.
 *
 * Defaults: loading → {@link SkeletonCard}, error → {@link ErrorState}
 * with `query.refetch` threaded into `onRetry` automatically. Both
 * fallbacks are overridable per call site.
 *
 * The empty slot is opt-in: pass `isEmpty` (a predicate over the
 * loaded data) AND `emptyFallback` together. If `isEmpty` returns true
 * but `emptyFallback` is omitted, the primitive renders nothing — this
 * matches the legacy behaviour where panels short-circuited an empty
 * result to `null`.
 */
export interface MagpieQueryCardProps<T> {
  /** TanStack query result; consumed read-only. */
  query: UseQueryResult<T, Error>
  /**
   * Renders the loaded, non-null data. The narrowing is done by the
   * primitive so the caller never has to re-check `if (!data)`.
   */
  children: (data: NonNullable<T>) => React.ReactNode
  /**
   * Optional human-readable prefix on the default
   * {@link ErrorState} banner (e.g. `"cache leverage"` →
   * `"cache leverage: request failed"`). Ignored when `errorFallback`
   * is supplied.
   */
  errorLabel?: string
  /**
   * Override the default `<SkeletonCard/>` for the loading state.
   * Useful for panels with bespoke skeletons that mirror their final
   * layout (a 4-cell KPI grid, a chart shell, etc.).
   */
  loadingFallback?: React.ReactNode
  /**
   * Override the default {@link ErrorState}. Receives the error and
   * `query.refetch` so a custom fallback can still wire a retry
   * affordance.
   */
  errorFallback?: (error: Error, refetch: () => void) => React.ReactNode
  /**
   * Predicate over non-null data; when it returns true, the primitive
   * renders {@link MagpieQueryCardProps.emptyFallback} instead of
   * invoking `children`.
   */
  isEmpty?: (data: NonNullable<T>) => boolean
  /**
   * Empty-state node. Paired with {@link MagpieQueryCardProps.isEmpty};
   * if `isEmpty` returns true but this is omitted, the primitive
   * renders nothing.
   */
  emptyFallback?: React.ReactNode
}

/**
 * Lifecycle wrapper for a TanStack query result. Replaces the
 * dashboard's hand-written triple-guard preamble
 * (`if (isLoading) ... if (isError) ... if (!data) return null`) with
 * a single render-prop wrapper.
 *
 * Branch order — first match wins:
 *
 * 1. `query.isLoading` → `loadingFallback` (default
 *    `<SkeletonCard/>`).
 * 2. `query.isError` → `errorFallback(error, refetch)` if supplied,
 *    else default `<ErrorState/>` with `query.refetch` wired into
 *    `onRetry`.
 * 3. `query.data == null` → renders `null` (data hasn't arrived; no
 *    error, no loading flag — defensive fall-through).
 * 4. `isEmpty?.(data) === true` → `emptyFallback ?? null`.
 * 5. Otherwise → `children(data)` where `data` is `NonNullable<T>`.
 *
 * The primitive is generic over the query's data type: the children
 * render-prop receives the narrowed `NonNullable<T>` directly, so
 * callers can destructure typed fields without re-checking for
 * `undefined`.
 *
 * Lives in `components/magpie/` per the `Magpie*` local-component
 * naming convention (see `feedback_magpie_component_prefix` memory).
 * The companion {@link ErrorState} primitive lives alongside.
 *
 * Issue #224 — PR 1 ships the primitive in isolation; panel
 * migrations land in PR 2+.
 */
export function MagpieQueryCard<T>(
  props: MagpieQueryCardProps<T>,
): React.ReactElement | null {
  const {
    query,
    children,
    errorLabel,
    loadingFallback,
    errorFallback,
    isEmpty,
    emptyFallback,
  } = props

  // Branch 1: loading. The fallback render uses a fragment so the
  // ReactNode union (which includes strings/numbers/arrays) is
  // assignable to ReactElement | null at the function's return type.
  if (query.isLoading) {
    return <>{loadingFallback ?? <SkeletonCard />}</>
  }

  // Branch 2: error. TanStack Query types `error` as `Error | null` —
  // null is impossible when `isError` is true, but tsc doesn't know
  // that, so we coerce to a synthetic Error rather than asserting
  // non-null.
  if (query.isError) {
    const error: Error = query.error ?? new Error('Request failed')
    if (errorFallback !== undefined) {
      return <>{errorFallback(error, query.refetch)}</>
    }
    return (
      <ErrorState error={error} label={errorLabel} onRetry={query.refetch} />
    )
  }

  // Branch 3: defensive null. Without explicit isLoading/isError but
  // also without data, there's no meaningful render — return null
  // rather than guessing.
  if (query.data == null) {
    return null
  }

  // Branches 4 + 5: data is non-null. The cast formalises what the
  // null check above proved at runtime; ts-strict doesn't auto-narrow
  // through the equality check on a generic type.
  const data = query.data as NonNullable<T>

  if (isEmpty?.(data) === true) {
    return <>{emptyFallback ?? null}</>
  }

  return <>{children(data)}</>
}
