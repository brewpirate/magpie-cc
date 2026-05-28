import { ClaudeStatusSchema, ErrorSchema } from '@helios/core'
import { createRoute, OpenAPIHono } from '@hono/zod-openapi'

/** Upstream Statuspage summary feed proxied by the `/claude` endpoint. */
const CLAUDE_STATUS_URL = 'https://status.claude.com/api/v2/summary.json'

/**
 * GET /status/claude — proxies Anthropic's public status summary so the
 * dashboard can render the platform-status badge without the browser
 * hitting (or knowing) the upstream URL. Returns 502 on any upstream
 * failure or shape mismatch.
 */
const getClaudeStatus = createRoute({
  method: 'get',
  path: '/claude',
  tags: ['Status'],
  summary: 'Proxy for status.claude.com summary',
  responses: {
    200: {
      content: { 'application/json': { schema: ClaudeStatusSchema } },
      description: 'Claude platform status',
    },
    502: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Upstream status page unavailable',
    },
  },
})

/**
 * HTTP route group exposing Anthropic's public Claude-status feed (proxied
 * so the dashboard can render the badge without leaking the upstream URL).
 * Pure fetch + forward; no DB dependency.
 */
export function statusRouter(): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getClaudeStatus, async (context) => {
    const response = await fetch(CLAUDE_STATUS_URL).catch(() => null)
    if (!response?.ok)
      return context.json({ error: 'upstream unavailable' }, 502)
    const raw = await response.json().catch(() => null)
    if (!raw) return context.json({ error: 'invalid upstream response' }, 502)
    const parsed = ClaudeStatusSchema.safeParse(raw)
    if (!parsed.success)
      return context.json({ error: 'upstream shape mismatch' }, 502)
    return context.json(parsed.data, 200)
  })

  return app
}
