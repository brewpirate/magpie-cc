import { afterEach, describe, expect, mock, test } from 'bun:test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ErrorState } from '../src/components/magpie/ErrorState'

// happy-dom is registered globally via `bunfig.toml` preload; React
// Testing Library mounts components into the synthetic DOM
// `globalThis.document`. Each test cleans up so the document tree
// doesn't accumulate across cases.
afterEach((): void => {
  cleanup()
})

describe('ErrorState', () => {
  test('renders error.message when error is an Error instance', () => {
    render(<ErrorState error={new Error('database unreachable')} />)
    expect(screen.getByText('database unreachable')).toBeTruthy()
  })

  test('renders the string itself when error is a string', () => {
    render(<ErrorState error="raw string error" />)
    expect(screen.getByText('raw string error')).toBeTruthy()
  })

  test('falls back to "Request failed" for unknown error types', () => {
    // A non-Error, non-string value (object / number / null) should
    // hit the defensive default rather than crash or render
    // `[object Object]`.
    render(<ErrorState error={{ unexpected: 'shape' }} />)
    expect(screen.getByText('Request failed')).toBeTruthy()
  })

  test('prefixes label with ": " separator before the message', () => {
    render(<ErrorState error={new Error('boom')} label="cache leverage" />)
    // The label + message render in the same div, so we assert on a
    // joined-text query rather than two separate matches.
    expect(screen.getByText('cache leverage: boom')).toBeTruthy()
  })

  test('omits the retry button when onRetry is undefined', () => {
    render(<ErrorState error={new Error('boom')} />)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  test('renders retry button and invokes onRetry once per click', () => {
    const onRetry = mock(() => {})
    render(<ErrorState error={new Error('boom')} onRetry={onRetry} />)
    const retryButton = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryButton)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
