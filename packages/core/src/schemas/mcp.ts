import { z } from 'zod'

/**
 * Aggregate statistics for a single MCP server over the selected time window.
 * Latency fields are null when fewer than 2 calls have been recorded (not
 * enough data for meaningful percentiles).
 */
export const McpServerSchema = z.object({
  server: z.string(),
  totalCalls: z.number(),
  errorCount: z.number(),
  avgLatencyMs: z.number().nullable(),
  p95LatencyMs: z.number().nullable(),
})
export type McpServer = z.infer<typeof McpServerSchema>

/**
 * Per-tool call statistics for an MCP server. `errorRate` is a fraction
 * (0–1), not a percentage. Latency fields are null for tools with fewer than
 * 2 recorded calls.
 */
export const McpToolSchema = z.object({
  tool: z.string(),
  callCount: z.number(),
  p50Ms: z.number().nullable(),
  p95Ms: z.number().nullable(),
  maxMs: z.number().nullable(),
  errorRate: z.number(),
})
export type McpTool = z.infer<typeof McpToolSchema>

/** Response of `/api/mcp` — list of per-server aggregate stats. */
export const McpServersResponseSchema = z.object({
  servers: z.array(McpServerSchema),
})
export type McpServersResponse = z.infer<typeof McpServersResponseSchema>

/**
 * Response of `/api/mcp/{server}/tools` — per-tool stats for one server.
 * `server` echoes the path param so callers can disambiguate when caching
 * multiple servers' tool lists in the same store.
 */
export const McpToolsResponseSchema = z.object({
  server: z.string(),
  tools: z.array(McpToolSchema),
})
export type McpToolsResponse = z.infer<typeof McpToolsResponseSchema>
