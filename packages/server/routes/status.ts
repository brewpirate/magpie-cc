import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { ErrorSchema } from '@helios/core'

const CLAUDE_STATUS_URL = 'https://status.claude.com/api/v2/summary.json'

const ClaudeStatusComponentResponse = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  group: z.boolean(),
  showcase: z.boolean(),
})

const ClaudeStatusResponse = z.object({
  status: z.object({
    indicator: z.string(),
    description: z.string(),
  }),
  components: z.array(ClaudeStatusComponentResponse),
})

const getClaudeStatus = createRoute({
  method: 'get',
  path: '/claude',
  tags: ['Status'],
  summary: 'Proxy for status.claude.com summary',
  responses: {
    200: {
      content: { 'application/json': { schema: ClaudeStatusResponse } },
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
    const parsed = ClaudeStatusResponse.safeParse(raw)
    if (!parsed.success)
      return context.json({ error: 'upstream shape mismatch' }, 502)
    return context.json(parsed.data, 200)
  })

  return app
}
