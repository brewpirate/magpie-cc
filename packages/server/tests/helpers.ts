/**
 * Shared helpers for server route tests. Hono routers expose `.fetch()`
 * directly, so test runners build a `Request` object and pass it in — no HTTP
 * server needed.
 */

import { expect } from 'bun:test'

import type { Dispatcher } from '../lib/dispatcher'


/**
 * Construct a {@link Request} for a Hono router under test. JSON body is
 * stringified and the `Content-Type` header is set automatically.
 */
export function makeRequest(
  method: string,
  path: string,
  body?: unknown,
): Request {
  const url = `http://localhost${path}`
  const init: RequestInit = { method }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  return new Request(url, init)
}


/**
 * Build a no-op {@link Dispatcher} for route tests that inject the dispatcher
 * seam but don't exercise it. Replaces the per-file `noopDispatcher()` factory
 * that was copy-pasted verbatim across the decisions / inbox / tasks /
 * sessions route tests — when the {@link Dispatcher} interface gains or loses a
 * method, this single definition is the one place that must change.
 */
export function noopDispatcher(): Dispatcher {
  return {
    enqueue: () => {},
    emergencyStop: () => {},
    emergencyStopAll: () => {},
    injectMessage: () => true,
    runningCount: () => 0,
    queueDepth: () => 0,
    runningTaskIds: () => [],
  }
}


/**
 * Assert that a route returned a 500 whose JSON body is `{ error: string }`
 * with the standard "<table> row validation failed" message. Replaces the
 * fetch-status-body-match assertion tail that was copy-pasted across every
 * route test that seeds a schema-violating row (decisions / inbox / schedules /
 * tasks). The error-response *shape* (`{ error: string }`) is the shared
 * knowledge here — if it changes, every one of those tests must change, so it
 * lives in one place.
 *
 * @param opts.response - The already-fetched {@link Response} from the route.
 * @param opts.table - The DB table whose row failed validation; interpolated
 *   into the expected `/<table> row validation failed/i` message.
 */
export async function expectRowValidationError(opts: {
  response: Response
  table: string
}): Promise<void> {
  const { response, table } = opts
  expect(response.status).toBe(500)
  const body = (await response.json()) as { error: string }
  expect(body.error).toMatch(new RegExp(`${table} row validation failed`, 'i'))
}
