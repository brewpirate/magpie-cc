import { afterEach, describe, expect, mock, test } from 'bun:test'
import type { UseQueryResult } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MagpieQueryCard } from '../src/components/magpie/MagpieQueryCard'

afterEach((): void => {
  cleanup()
})

/**
 * Shape of the data the test cards render. Kept tiny so each case
 * focuses on the lifecycle slot rather than the body.
 */
interface TestData {
  items: string[]
}

/**
 * Patch shape for the test `UseQueryResult` factory — same widening
 * trick the demo route uses: `refetch` is loosened to
 * `() => Promise<unknown>` so test cases don't have to model v5's
 * `QueryObserverResult<T,E>` return type.
 */
type QueryPatch<T> = Omit<Partial<UseQueryResult<T, Error>>, 'refetch'> & {
  refetch?: () => Promise<unknown>
}

/**
 * Builds a `UseQueryResult<T, Error>`-compatible object from a minimal
 * patch. Only the fields {@link MagpieQueryCard} reads are honest;
 * the rest are filled with defaults and the result is cast through
 * `unknown` on the way out.
 */
function makeQuery<T>(patch: QueryPatch<T>): UseQueryResult<T, Error> {
  const base: QueryPatch<T> = {
    isLoading: false,
    isError: false,
    isSuccess: false,
    isPending: false,
    isFetching: false,
    data: undefined,
    error: null,
    refetch: (): Promise<unknown> => Promise.resolve(),
  }
  return { ...base, ...patch } as unknown as UseQueryResult<T, Error>
}

describe('MagpieQueryCard', () => {
  test('renders default <SkeletonCard/> when isLoading=true', () => {
    const query = makeQuery<TestData>({ isLoading: true })
    const { container } = render(
      <MagpieQueryCard query={query}>
        {(data) => <div>{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    // SkeletonCard renders a <div class="space-y-3 rounded-card …">
    // with four child <Skeleton/> blocks; assert presence by class
    // hook (the `rounded-card` token is unique to Card-shaped UI).
    expect(container.querySelector('.rounded-card')).toBeTruthy()
  })

  test('renders custom loadingFallback when supplied during loading', () => {
    const query = makeQuery<TestData>({ isLoading: true })
    render(
      <MagpieQueryCard
        query={query}
        loadingFallback={<div data-testid="custom-load">custom loading</div>}
      >
        {(data) => <div>{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    expect(screen.getByTestId('custom-load')).toBeTruthy()
    // SkeletonCard's signature class must NOT also be present.
    expect(document.querySelector('.rounded-card')).toBeNull()
  })

  test('renders default <ErrorState/> with errorLabel prefix on error', () => {
    const query = makeQuery<TestData>({
      isError: true,
      error: new Error('boom'),
    })
    render(
      <MagpieQueryCard query={query} errorLabel="demo">
        {(data) => <div>{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    expect(screen.getByText('demo: boom')).toBeTruthy()
    // Retry button is wired by default (refetch is supplied).
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  test('errorFallback receives (error, refetch) and replaces the default banner', () => {
    const refetch = mock(() => Promise.resolve())
    const query = makeQuery<TestData>({
      isError: true,
      error: new Error('overridden'),
      refetch,
    })
    render(
      <MagpieQueryCard
        query={query}
        errorFallback={(error, providedRefetch) => (
          <button
            type="button"
            data-testid="custom-error"
            onClick={providedRefetch}
          >
            {error.message}
          </button>
        )}
      >
        {(data) => <div>{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    expect(screen.getByTestId('custom-error').textContent).toBe('overridden')
    // Default ErrorState retry button must NOT also be rendered.
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    // The supplied refetch is the one wired into the custom button.
    fireEvent.click(screen.getByTestId('custom-error'))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  test('renders null when data is undefined and no loading/error flag set', () => {
    const query = makeQuery<TestData>({ data: undefined })
    const { container } = render(
      <MagpieQueryCard query={query}>
        {(data) => <div data-testid="should-not-appear">{data.items[0]}</div>}
      </MagpieQueryCard>,
    )
    // No children rendered into the container.
    expect(container.children.length).toBe(0)
  })

  test('invokes children with non-null data on the happy path', () => {
    const query = makeQuery<TestData>({
      data: { items: ['alpha', 'beta'] },
      isSuccess: true,
    })
    render(
      <MagpieQueryCard query={query}>
        {(data) => <div data-testid="body">{data.items.join('|')}</div>}
      </MagpieQueryCard>,
    )
    expect(screen.getByTestId('body').textContent).toBe('alpha|beta')
  })

  test('renders emptyFallback when isEmpty returns true', () => {
    const query = makeQuery<TestData>({
      data: { items: [] },
      isSuccess: true,
    })
    render(
      <MagpieQueryCard
        query={query}
        isEmpty={(data) => data.items.length === 0}
        emptyFallback={<div data-testid="empty">nothing here</div>}
      >
        {(data) => <div data-testid="body">{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    expect(screen.getByTestId('empty')).toBeTruthy()
    expect(screen.queryByTestId('body')).toBeNull()
  })

  test('renders children when isEmpty returns false', () => {
    const query = makeQuery<TestData>({
      data: { items: ['one'] },
      isSuccess: true,
    })
    render(
      <MagpieQueryCard
        query={query}
        isEmpty={(data) => data.items.length === 0}
        emptyFallback={<div data-testid="empty">nothing</div>}
      >
        {(data) => <div data-testid="body">{data.items[0]}</div>}
      </MagpieQueryCard>,
    )
    expect(screen.getByTestId('body').textContent).toBe('one')
    expect(screen.queryByTestId('empty')).toBeNull()
  })

  test('renders nothing when isEmpty=>true but emptyFallback is omitted', () => {
    const query = makeQuery<TestData>({
      data: { items: [] },
      isSuccess: true,
    })
    const { container } = render(
      <MagpieQueryCard
        query={query}
        isEmpty={(data) => data.items.length === 0}
      >
        {(data) => <div data-testid="body">{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    // No emptyFallback, no children — nothing rendered.
    expect(container.children.length).toBe(0)
  })

  test('default error fallback retry button invokes query.refetch exactly once', () => {
    const refetch = mock(() => Promise.resolve())
    const query = makeQuery<TestData>({
      isError: true,
      error: new Error('boom'),
      refetch,
    })
    render(
      <MagpieQueryCard query={query}>
        {(data) => <div>{data.items.join(',')}</div>}
      </MagpieQueryCard>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})
