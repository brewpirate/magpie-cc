import { createFileRoute } from '@tanstack/react-router'
import type { UseQueryResult } from '@tanstack/react-query'
import type React from 'react'
import { useState } from 'react'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { EmptyState, Skeleton } from '@/components/ui/Skeleton'

/**
 * `/dev/magpie` — an internal demo route that exercises every
 * lifecycle slot of {@link MagpieQueryCard} side-by-side without
 * touching real data. Each card fabricates a {@link UseQueryResult}
 * to force a specific state, so the page renders deterministically
 * regardless of server state.
 *
 * Intended audience: developers and reviewers verifying the primitive
 * before adopting it in real panels (issue #224, PR 1). Not linked
 * from the sidebar — direct URL navigation only.
 *
 * Design decisions resolved by issue #224 PR 1 (also surfaced in the
 * `<DesignDecisionList/>` block below):
 *
 * 1. `minLoadingMs` dropped — flicker suppression isn't a lifecycle
 *    concern.
 * 2. `<ErrorState/>` lands new; `<PanelError/>` stays untouched until
 *    panel migrations begin.
 * 3. `isEmpty` + `emptyFallback` stay flat, coupled props.
 * 4. Render-prop receives `NonNullable<T>` — primitive narrows.
 * 5. Multi-query case composes into one view-model at the panel
 *    layer (demo'd at the bottom).
 * 6. Default `errorFallback` threads `query.refetch` into
 *    `<ErrorState onRetry>` automatically.
 * 7. `isLoading` (not `isPending`) — matches existing panels.
 * 8. Flat layout: two files in `components/magpie/`, no barrel.
 */
export const Route = createFileRoute('/dev/magpie')({
  component: MagpieDemoPage,
})

/**
 * Shape of the dummy data the success-path demo card renders. Defined
 * once so both the "Success" card and the "Empty" card share the same
 * generic type — the empty card passes an empty `items[]`, the
 * success card passes seeded rows.
 */
interface DemoData {
  items: Array<{ id: string; label: string; value: number }>
}

/**
 * Fabricates a {@link UseQueryResult} shape from a minimal patch so a
 * demo card can force any lifecycle state without a real hook. Only
 * the fields {@link MagpieQueryCard} reads (`isLoading`, `isError`,
 * `data`, `error`, `refetch`) need to be honest; the rest are cast
 * via `as unknown as` so the v5 type's ~20 fields don't force the
 * caller to populate every one.
 */
/** Loose `UseQueryResult` patch shape that the demo cells supply. The
 *  real `UseQueryResult.refetch` returns
 *  `Promise<QueryObserverResult<T,E>>`; demos don't model that, so the
 *  patch widens `refetch` to `() => Promise<unknown>` and the
 *  synthesised result is cast through `unknown` on the way out. */
type FakeQueryPatch<T> = Omit<Partial<UseQueryResult<T, Error>>, 'refetch'> & {
  refetch?: () => Promise<unknown>
}

/** Fabricates a `UseQueryResult<T, Error>` from a minimal patch so a
 *  demo cell can force any lifecycle state without a real hook. */
function fakeQuery<T>(patch: FakeQueryPatch<T>): UseQueryResult<T, Error> {
  const defaults: FakeQueryPatch<T> = {
    isLoading: false,
    isError: false,
    isSuccess: false,
    isPending: false,
    isFetching: false,
    data: undefined,
    error: null,
    refetch: (): Promise<unknown> => Promise.resolve(),
  }
  return { ...defaults, ...patch } as unknown as UseQueryResult<T, Error>
}

/**
 * Renders the body of the success-path card with typed `data`. Kept
 * as a separate component to verify the render-prop callsite
 * destructures `NonNullable<T>` cleanly without a re-narrowing
 * `if (!data)` guard.
 */
function DemoTable({ data }: { data: DemoData }): React.ReactElement {
  return (
    <table className="w-full font-mono text-xs">
      <thead className="text-muted-foreground">
        <tr>
          <th className="text-left">ID</th>
          <th className="text-left">Label</th>
          <th className="text-right">Value</th>
        </tr>
      </thead>
      <tbody>
        {data.items.map((row) => (
          <tr key={row.id} className="border-border/40 border-t">
            <td className="py-1">{row.id}</td>
            <td className="py-1">{row.label}</td>
            <td className="py-1 text-right">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Custom 4-cell loading fallback that mimics a KPI-strip layout —
 * proves the `loadingFallback` prop overrides the default
 * `<SkeletonCard/>`.
 */
function CustomKpiSkeleton(): React.ReactElement {
  // Stable tile ids so React's reconciler has a key per cell and the
  // demo doesn't fire a key-warning in dev.
  const tileIds = ['total', 'effective', 'cost', 'burn'] as const
  return (
    <div className="grid grid-cols-4 gap-3">
      {tileIds.map((tileId) => (
        <Skeleton key={tileId} className="h-20" />
      ))}
    </div>
  )
}

/**
 * Custom error pane — proves `errorFallback` receives both `error`
 * and `refetch`. The `refetch` here is the fabricated one from
 * {@link fakeQuery}, so clicking the button increments a local
 * counter the page displays.
 */
function CustomErrorPane({
  error,
  refetch,
}: {
  error: Error
  refetch: () => void
}): React.ReactElement {
  return (
    <div className="rounded-lg border border-status-amber/40 bg-status-amber/10 p-3 text-status-amber text-xs">
      <p className="font-mono">
        <span className="font-semibold">Custom fallback:</span> {error.message}
      </p>
      <button
        type="button"
        onClick={refetch}
        className="mt-2 rounded border border-status-amber/40 px-2 py-1 hover:bg-status-amber/10"
      >
        Try again
      </button>
    </div>
  )
}

/**
 * Composes two fabricated query results into a single
 * {@link UseQueryResult}-shaped view-model. This is the
 * recommended pattern for panels that fan multiple hooks into one
 * lifecycle (decision #5): the primitive only sees one query, the
 * panel owns the composition.
 *
 * The cast at the end formalises that the synthesised object satisfies
 * the subset of {@link UseQueryResult} that {@link MagpieQueryCard}
 * reads — a real `composeQuery<T>` helper that returns a typed
 * subset is flagged as a PR 2 seam.
 */
interface ComposedView {
  primary: { value: string }
  secondary: { audit: string }
}
/** Fans two fabricated queries into one synthesised `UseQueryResult`.
 *  Demonstrates the recommended panel-layer composition pattern for
 *  the multi-query case (issue #224 decision #5). */
function composeView(
  primary: UseQueryResult<{ value: string }, Error>,
  secondary: UseQueryResult<{ audit: string }, Error>,
): UseQueryResult<ComposedView, Error> {
  // The lifecycle is driven by the primary query; the secondary's
  // loading state is intentionally non-blocking — it matches the
  // real-world shape (e.g. main data + audit log, where the audit can
  // arrive late without delaying the render).
  const synth = {
    isLoading: primary.isLoading,
    isError: primary.isError,
    isSuccess: primary.isSuccess && secondary.isSuccess,
    isPending: primary.isPending,
    isFetching: primary.isFetching || secondary.isFetching,
    error: primary.error,
    refetch: (): Promise<unknown> =>
      Promise.all([primary.refetch(), secondary.refetch()]),
    data:
      primary.data === undefined
        ? undefined
        : ({
            primary: primary.data,
            secondary: secondary.data ?? { audit: '(audit pending)' },
          } as ComposedView),
  }
  return synth as unknown as UseQueryResult<ComposedView, Error>
}

/**
 * Header block listing the resolved design decisions so a developer
 * landing on this page sees the contract without hunting through the
 * issue. Kept inline (not its own file) — it's demo plumbing, not a
 * reusable component.
 */
function DesignDecisionList(): React.ReactElement {
  const items: Array<{ title: string; body: string }> = [
    {
      title: '1. minLoadingMs dropped',
      body: 'Flicker suppression isn’t lifecycle. YAGNI until a real panel flickers.',
    },
    {
      title: '2. <ErrorState/> lands new',
      body: '<PanelError/> stays untouched in PR 1; renaming/sharing happens with the migrations.',
    },
    {
      title: '3. Flat empty-state API',
      body: 'isEmpty + emptyFallback are two coupled flat props (mirrors loadingFallback / errorFallback).',
    },
    {
      title: '4. Children receive NonNullable<T>',
      body: 'Primitive narrows before invoking the render-prop. Callers don’t re-check `if (!data)`.',
    },
    {
      title: '5. Multi-query composes in the panel',
      body: 'Panels fan N hooks into one synthesised UseQueryResult and pass it to MagpieQueryCard.',
    },
    {
      title: '6. Default errorFallback wires refetch',
      body: 'Default ErrorState gets onRetry=query.refetch automatically; custom fallback receives (error, refetch).',
    },
    {
      title: '7. isLoading, not isPending',
      body: 'Matches the 49 existing panels in PR 1; no v5 semantic migration needed.',
    },
    {
      title: '8. Flat layout under magpie/',
      body: 'Two files, no barrel. EmptyState stays in ui/Skeleton.tsx (relocating churns 77+ callers).',
    },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle>MagpieQueryCard — design decisions</CardTitle>
        <CardDescription>
          Issue #224, PR 1. Each card below demonstrates one lifecycle slot.
        </CardDescription>
      </CardHeader>
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((decisionEntry) => (
          <li
            key={decisionEntry.title}
            className="rounded-lg border border-border/60 p-2"
          >
            <p className="font-mono text-foreground text-xs">
              {decisionEntry.title}
            </p>
            <p className="mt-1 text-muted-foreground text-xs">
              {decisionEntry.body}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/**
 * Wraps each demo cell in a labelled outer container so the operator
 * can see "what state is supposed to render" vs the actual primitive
 * output. The thin border outlines where the primitive's body lives.
 */
function DemoCell({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <div className="rounded-lg border border-border/60 border-dashed p-2">
        {children}
      </div>
    </Card>
  )
}

/**
 * Top-level page component. Eight demo cells, one per lifecycle slot.
 * State for the retry-counter cards is local so the operator can see
 * each click landing.
 */
function MagpieDemoPage(): React.ReactElement {
  const [defaultRetryCount, setDefaultRetryCount] = useState(0)
  const [customRetryCount, setCustomRetryCount] = useState(0)
  const [composedRetryCount, setComposedRetryCount] = useState(0)

  // Each cell's fabricated query is built inline so the patch is
  // colocated with the cell it drives — easier to read than 8
  // top-of-function declarations.

  const loadingDefaultQuery = fakeQuery<DemoData>({ isLoading: true })

  const loadingCustomQuery = fakeQuery<DemoData>({ isLoading: true })

  const errorDefaultQuery = fakeQuery<DemoData>({
    isError: true,
    error: new Error('something failed'),
    refetch: (): Promise<unknown> => {
      setDefaultRetryCount((previous) => previous + 1)
      return Promise.resolve()
    },
  })

  const errorCustomQuery = fakeQuery<DemoData>({
    isError: true,
    error: new Error('custom-fallback territory'),
    refetch: (): Promise<unknown> => {
      setCustomRetryCount((previous) => previous + 1)
      return Promise.resolve()
    },
  })

  const emptyWithFallbackQuery = fakeQuery<DemoData>({
    data: { items: [] },
    isSuccess: true,
  })

  const emptyWithoutFallbackQuery = fakeQuery<DemoData>({
    data: { items: [] },
    isSuccess: true,
  })

  const successQuery = fakeQuery<DemoData>({
    data: {
      items: [
        { id: 'alpha', label: 'Alpha row', value: 42 },
        { id: 'beta', label: 'Beta row', value: 1337 },
        { id: 'gamma', label: 'Gamma row', value: 8 },
      ],
    },
    isSuccess: true,
  })

  // Multi-query compose — fabricate two queries, fan them into one.
  const primaryQuery = fakeQuery<{ value: string }>({
    data: { value: 'primary loaded' },
    isSuccess: true,
    refetch: (): Promise<unknown> => {
      setComposedRetryCount((previous) => previous + 1)
      return Promise.resolve()
    },
  })
  const secondaryQuery = fakeQuery<{ audit: string }>({
    data: { audit: 'audit trail entry #1' },
    isSuccess: true,
  })
  const composedQuery = composeView(primaryQuery, secondaryQuery)

  return (
    <div className="space-y-4">
      <DesignDecisionList />

      <div className="grid gap-4 lg:grid-cols-2">
        <DemoCell
          title="1. Loading — default skeleton"
          description="Forced isLoading=true. No loadingFallback supplied; primitive renders <SkeletonCard/>."
        >
          <MagpieQueryCard query={loadingDefaultQuery}>
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="2. Loading — custom fallback"
          description="Forced isLoading=true with loadingFallback={<CustomKpiSkeleton/>}."
        >
          <MagpieQueryCard
            query={loadingCustomQuery}
            loadingFallback={<CustomKpiSkeleton />}
          >
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="3. Error — default ErrorState with retry"
          description={`Forced isError=true. Default <ErrorState/> renders with errorLabel and an onRetry wired to query.refetch. Click count: ${defaultRetryCount}.`}
        >
          <MagpieQueryCard
            query={errorDefaultQuery}
            errorLabel="demo: load failed"
          >
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="4. Error — custom fallback"
          description={`Forced isError=true with errorFallback={(error, refetch) => <CustomErrorPane/>}. Click count: ${customRetryCount}.`}
        >
          <MagpieQueryCard
            query={errorCustomQuery}
            errorFallback={(error: Error, refetch: () => void) => (
              <CustomErrorPane error={error} refetch={refetch} />
            )}
          >
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="5. Empty — isEmpty + emptyFallback"
          description="Data loaded as { items: [] }; isEmpty=(d)=>d.items.length===0 with emptyFallback={<EmptyState/>}."
        >
          <MagpieQueryCard
            query={emptyWithFallbackQuery}
            isEmpty={(data: DemoData) => data.items.length === 0}
            emptyFallback={
              <EmptyState
                message="No rows in this window"
                detail="Try a wider range."
              />
            }
          >
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="6. Empty — without emptyFallback"
          description="isEmpty returns true but emptyFallback is omitted. Primitive renders nothing — the dashed border below outlines the empty body."
        >
          <MagpieQueryCard
            query={emptyWithoutFallbackQuery}
            isEmpty={(data: DemoData) => data.items.length === 0}
          >
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="7. Success — render-prop happy path"
          description="data={items:[…]} loaded; children receives NonNullable<T>. The table below uses typed fields directly without an `if (!data)` guard."
        >
          <MagpieQueryCard query={successQuery}>
            {(data: DemoData) => <DemoTable data={data} />}
          </MagpieQueryCard>
        </DemoCell>

        <DemoCell
          title="8. Multi-query compose"
          description={`Two fabricated queries → composeView() → one UseQueryResult driving the primitive. The audit query is non-blocking. Click count from composed refetch: ${composedRetryCount}.`}
        >
          <MagpieQueryCard query={composedQuery} errorLabel="composed">
            {(data: ComposedView) => (
              // Per-pair flex rows instead of a grid with an
              // arbitrary `grid-cols-[max-content_1fr]` template.
              // HTML5 allows wrapping a name/value pair in a `<div>`
              // inside `<dl>`, so the structure stays semantic
              // without reaching for an arbitrary Tailwind value.
              <dl className="space-y-1 font-mono text-xs">
                <div className="flex gap-3">
                  <dt className="text-muted-foreground">primary</dt>
                  <dd className="text-foreground">{data.primary.value}</dd>
                </div>
                <div className="flex gap-3">
                  <dt className="text-muted-foreground">secondary</dt>
                  <dd className="text-foreground">{data.secondary.audit}</dd>
                </div>
              </dl>
            )}
          </MagpieQueryCard>
        </DemoCell>
      </div>
    </div>
  )
}
