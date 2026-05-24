import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { execWrite } from 'zqlite'
import { getMcpServers, getMcpToolStats } from '../lib/mcp_analyzer'
import { McpServerSchema, McpToolSchema } from '@helios/core'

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
        'application/json': {
          schema: z.object({ servers: z.array(McpServerSchema) }),
        },
      },
      description: 'OK',
    },
  },
})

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
        'application/json': {
          schema: z.object({
            server: z.string(),
            tools: z.array(McpToolSchema),
          }),
        },
      },
      description: 'OK',
    },
  },
})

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

export function mcpRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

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
        tools: getMcpToolStats(db, server, range) as z.infer<
          typeof McpToolSchema
        >[],
      },
      200,
    )
  })

  app.openapi(postMcpSync, (context) => {
    const servers = getMcpServers(db, '30d')
    execWrite(db, () => {
      for (const server of servers) {
        db.prepare(
          `INSERT OR REPLACE INTO mcp_stats (server, tools, total_tokens, error, measured_at) VALUES (?,?,?,?,?)`,
        ).run(server.server, null, null, null, new Date().toISOString())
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
