import { z } from 'zod'
import { createInsertSchema } from 'zqlite'

/**
 * Row schema for the `otel_events` table. AUTOINCREMENT primary key means DDL
 * is hand-written — `zodToSqliteDDL` cannot emit `INTEGER PRIMARY KEY AUTOINCREMENT`.
 * `id` is optional here because it is absent on insert and present on select.
 */
export const OtelEventRowSchema = z.object({
  id: z.number().int().optional(),
  event_name: z.string(),
  session_id: z.string().nullable(),
  prompt_id: z.string().nullable(),
  timestamp: z.iso.datetime(),
  model: z.string().nullable(),
  tool_name: z.string().nullable(),
  tool_success: z.number().int().nullable(),
  tool_duration_ms: z.number().int().nullable(),
  tool_error: z.string().nullable(),
  cost_usd: z.number().nullable(),
  api_duration_ms: z.number().int().nullable(),
  input_tokens: z.number().int().nullable(),
  output_tokens: z.number().int().nullable(),
  cache_read_tokens: z.number().int().nullable(),
  cache_create_tokens: z.number().int().nullable(),
  speed: z.string().nullable(),
  error_message: z.string().nullable(),
  status_code: z.string().nullable(),
  attempt_count: z.number().int().nullable(),
  skill_name: z.string().nullable(),
  skill_source: z.string().nullable(),
  prompt_length: z.number().int().nullable(),
  decision: z.string().nullable(),
  decision_source: z.string().nullable(),
  request_id: z.string().nullable(),
  tool_result_size_bytes: z.number().int().nullable(),
  mcp_server_scope: z.string().nullable(),
  plugin_name: z.string().nullable(),
  plugin_version: z.string().nullable(),
  marketplace_name: z.string().nullable(),
  install_trigger: z.string().nullable(),
  mcp_server_name: z.string().nullable(),
  mcp_tool_name: z.string().nullable(),
  received_at: z.iso.datetime(),
})

export type OtelEventRow = z.infer<typeof OtelEventRowSchema>

export const OtelEventRowInsertSchema = createInsertSchema(OtelEventRowSchema)

/** Hand-written DDL required for `INTEGER PRIMARY KEY AUTOINCREMENT`. */
export const CREATE_OTEL_EVENTS_DDL = `CREATE TABLE IF NOT EXISTS otel_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_name TEXT NOT NULL,
  session_id TEXT,
  prompt_id TEXT,
  timestamp TEXT NOT NULL,
  model TEXT,
  tool_name TEXT,
  tool_success INTEGER,
  tool_duration_ms INTEGER,
  tool_error TEXT,
  cost_usd REAL,
  api_duration_ms INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_create_tokens INTEGER,
  speed TEXT,
  error_message TEXT,
  status_code TEXT,
  attempt_count INTEGER,
  skill_name TEXT,
  skill_source TEXT,
  prompt_length INTEGER,
  decision TEXT,
  decision_source TEXT,
  request_id TEXT,
  tool_result_size_bytes INTEGER,
  mcp_server_scope TEXT,
  plugin_name TEXT,
  plugin_version TEXT,
  marketplace_name TEXT,
  install_trigger TEXT,
  mcp_server_name TEXT,
  mcp_tool_name TEXT,
  received_at TEXT NOT NULL
)`

export const OTEL_EVENTS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_otel_events_ts ON otel_events(timestamp DESC)',
  'CREATE INDEX IF NOT EXISTS idx_otel_events_event ON otel_events(event_name, timestamp DESC)',
  'CREATE INDEX IF NOT EXISTS idx_otel_events_session ON otel_events(session_id, timestamp DESC)',
  'CREATE INDEX IF NOT EXISTS idx_otel_events_tool ON otel_events(tool_name, timestamp DESC)',
  'CREATE INDEX IF NOT EXISTS idx_otel_events_mcp ON otel_events(mcp_server_name, mcp_tool_name)',
]

/**
 * Row schema for the `otel_metrics` table. AUTOINCREMENT primary key; DDL is
 * hand-written for the same reason as `otel_events`.
 */
export const OtelMetricRowSchema = z.object({
  id: z.number().int().optional(),
  metric_name: z.string(),
  metric_type: z.string(),
  value: z.number(),
  session_id: z.string().nullable(),
  model: z.string().nullable(),
  timestamp: z.iso.datetime(),
})

export type OtelMetricRow = z.infer<typeof OtelMetricRowSchema>

export const OtelMetricRowInsertSchema = createInsertSchema(OtelMetricRowSchema)

/** Hand-written DDL required for `INTEGER PRIMARY KEY AUTOINCREMENT`. */
export const CREATE_OTEL_METRICS_DDL = `CREATE TABLE IF NOT EXISTS otel_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  metric_name TEXT NOT NULL,
  metric_type TEXT NOT NULL,
  value REAL NOT NULL,
  session_id TEXT,
  model TEXT,
  timestamp TEXT NOT NULL
)`

export const OTEL_METRICS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_otel_metrics_name_ts ON otel_metrics(metric_name, timestamp DESC)',
]
