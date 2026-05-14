import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `mcp_stats` table. One row per MCP server — stores the
 * last measured tool count, token usage, and error state.
 */
export const McpStatRowSchema = z.object({
  server: z.string(),
  tools: z.number().int().nullable(),
  total_tokens: z.number().int().nullable(),
  error: z.string().nullable(),
  measured_at: z.iso.datetime(),
})

export type McpStatRow = z.infer<typeof McpStatRowSchema>

export const McpStatRowInsertSchema = createInsertSchema(McpStatRowSchema)
export const McpStatRowUpdateSchema = createUpdateSchema(
  McpStatRowSchema,
).extend({
  server: z.string(),
})

export const CREATE_MCP_STATS_DDL = zodToSqliteDDL({
  table: 'mcp_stats',
  schema: McpStatRowSchema,
  primaryKey: ['server'],
})

/**
 * Row schema for the `mcp_schemas` table. One row per (server, tool) pair —
 * stores the raw JSON schema for each tool and its token cost estimate.
 */
export const McpSchemaRowSchema = z.object({
  server: z.string(),
  tool: z.string(),
  schema_json: z.string().nullable(),
  tokens: z.number().int().nullable(),
  collected_at: z.iso.datetime(),
})

export type McpSchemaRow = z.infer<typeof McpSchemaRowSchema>

export const McpSchemaRowInsertSchema = createInsertSchema(McpSchemaRowSchema)
export const McpSchemaRowUpdateSchema = createUpdateSchema(
  McpSchemaRowSchema,
).extend({
  server: z.string(),
  tool: z.string(),
})

export const CREATE_MCP_SCHEMAS_DDL = zodToSqliteDDL({
  table: 'mcp_schemas',
  schema: McpSchemaRowSchema,
  primaryKey: ['server', 'tool'],
})
