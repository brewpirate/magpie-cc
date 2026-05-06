/**
 * Shared helpers for server route tests. Hono routers expose `.fetch()`
 * directly, so test runners build a `Request` object and pass it in — no HTTP
 * server needed.
 */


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
