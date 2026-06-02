import {
  type McpServerSchema,
  McpServersResponseSchema,
  McpStatRowInsertSchema,
  type McpToolSchema,
  McpToolsResponseSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineWrite, execWrite, type SqliteAdapter } from 'zqlite'
import { getMcpServers, getMcpToolStats } from '../lib/mcp_analyzer'

/**
 * GET /mcp — lists every MCP server with its latency stats over the requested
 * range (7d or 30d). Top-level view for the dashboard's MCP panel.
 */
const getMcp = createRoute({
  method: 'get',
  path: '/',
  tags: ['MCP'],
  summary: 'List MCP servers with latency stats',
  request: {
    query: z.object({ range: z.enum(['7d', '30d']).optional().default('7d') }),
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: McpServersResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /mcp/{server}/tools — per-tool latency + call-count breakdown for a
 * single MCP server over the requested range, feeding the drill-down view of
 * the dashboard's MCP panel.
 */
const getMcpTools = createRoute({
  method: 'get',
  path: '/{server}/tools',
  tags: ['MCP'],
  summary: 'Per-tool breakdown for an MCP server',
  request: {
    params: z.object({ server: z.string() }),
    query: z.object({ range: z.enum(['7d', '30d']).optional().default('7d') }),
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: McpToolsResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * POST /mcp/sync — rebuilds the `mcp_stats` table from raw OTEL data so the
 * MCP panel reflects the latest per-server activity. Returns how many server
 * rows were written.
 */
const postMcpSync = createRoute({
  method: 'post',
  path: '/sync',
  tags: ['MCP'],
  summary: 'Rebuild mcp_stats from OTEL data',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ synced: z.number() }) },
      },
      description: 'OK',
    },
  },
})

/**
 * POST /mcp/measure — kicks off a schema-size measurement run for each MCP
 * server. Requires the dispatcher to spawn the measuring subprocess; the
 * route itself only acknowledges the request (see the handler's stub
 * response).
 */
const postMcpMeasure = createRoute({
  method: 'post',
  path: '/measure',
  tags: ['MCP'],
  summary: 'Measure MCP schema sizes (requires dispatcher)',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ started: z.boolean(), message: z.string() }),
        },
      },
      description: 'OK',
    },
  },
})

/**
 * HTTP route group for MCP server diagnostics. Surfaces per-server tool
 * counts, error states, and last-seen timestamps from the `mcp_stats`
 * table; the dashboard's MCP panel reads from this group.
 */
export function mcpRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const upsertMcpStat = defineWrite({
    db,
    params: McpStatRowInsertSchema,
    sql: `INSERT OR REPLACE INTO mcp_stats (server, tools, total_tokens, error, measured_at)
          VALUES ($server, $tools, $total_tokens, $error, $measured_at)`,
  })

  app.openapi(getMcp, (context) => {
    const { range } = context.req.valid('query')
    return context.json(
      {
        servers: getMcpServers(db, range) as z.infer<typeof McpServerSchema>[],
      },
      200,
    )
  })

  app.openapi(getMcpTools, (context) => {
    const { server } = context.req.valid('param')
    const { range } = context.req.valid('query')
    return context.json(
      {
        server,
        tools: getMcpToolStats({ db, server, range }) as z.infer<
          typeof McpToolSchema
        >[],
      },
      200,
    )
  })

  app.openapi(postMcpSync, (context) => {
    const servers = getMcpServers(db, '30d')
    const measuredAt = new Date().toISOString()
    execWrite(db, () => {
      for (const server of servers) {
        upsertMcpStat.run({
          server: server.server,
          tools: null,
          total_tokens: null,
          error: null,
          measured_at: measuredAt,
        })
      }
    })
    return context.json({ synced: servers.length }, 200)
  })

  app.openapi(postMcpMeasure, (context) =>
    context.json(
      { started: false, message: 'Schema measurement requires dispatcher' },
      200,
    ),
  )

  return app
}
