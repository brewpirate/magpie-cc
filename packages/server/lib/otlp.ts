import { createLogger, errorMessage, splitMcpToolName } from '@helios/core'
import { z } from 'zod'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'

/** Module logger for the OTLP/HTTP ingest path (logs + metrics). */
const logger = createLogger('otlp')

/**
 * ---- OTLP/HTTP JSON structure ----
 * attributes is [{key, value: {stringValue | intValue | boolValue | doubleValue}}]
 */
const OtlpAnyValue = z.object({
  stringValue: z.string().optional(),
  intValue: z.union([z.number(), z.string()]).optional(),
  boolValue: z.boolean().optional(),
  doubleValue: z.number().optional(),
})
const OtlpAttributeSchema = z.object({ key: z.string(), value: OtlpAnyValue })
const OtlpAttributesSchema = z.array(OtlpAttributeSchema)

export type OtlpAttribute = z.infer<typeof OtlpAttributeSchema>

// LogRecord inside a scopeLogs array
/**
 * One OTLP log record as Claude Code's exporter emits it. Timestamps,
 * attributes, and body are all optional/`unknown` because the exporter version
 * varies and {@link parseLogRecord} is the layer that validates and normalises
 * them — this schema only asserts the envelope shape.
 */
const LogRecord = z.object({
  timeUnixNano: z.union([z.string(), z.number()]).optional(),
  observedTimeUnixNano: z.union([z.string(), z.number()]).optional(),
  attributes: z.unknown().optional(),
  body: z.unknown().optional(),
})

/** Intermediate OTLP nesting level: a scope's array of {@link LogRecord}s. */
const ScopeLogs = z.object({ logRecords: z.array(LogRecord).default([]) })
/** Intermediate OTLP nesting level: a resource's array of {@link ScopeLogs}. */
const ResourceLogs = z.object({ scopeLogs: z.array(ScopeLogs).default([]) })
/**
 * Top-level Zod schema for an OTLP/HTTP logs payload (the body Claude
 * Code's exporter POSTs to `/v1/logs`). Mirrors the protobuf shape:
 * `resourceLogs[].scopeLogs[].logRecords[]`. Used by the otel router to
 * validate at the seam before persisting via {@link insertLogBatch}.
 */
export const OtlpLogsPayload = z.object({
  resourceLogs: z.array(ResourceLogs).default([]),
})

// Metrics
/**
 * One OTLP metric data point. The numeric value arrives as either `asDouble`
 * or `asInt` (and int may itself be a string) depending on the metric type and
 * exporter, so both are optional and the inserter picks whichever is present.
 */
const NumberDataPoint = z.object({
  timeUnixNano: z.union([z.string(), z.number()]).optional(),
  asDouble: z.number().optional(),
  asInt: z.union([z.number(), z.string()]).optional(),
  attributes: z.unknown().optional(),
})
/**
 * One OTLP metric. Either a `sum` (monotonic counter) or a `gauge` carries the
 * data points; both are optional so a single schema covers Claude Code's mix
 * of counter and gauge metrics without a discriminated union.
 */
const Metric = z.object({
  name: z.string(),
  sum: z
    .object({ dataPoints: z.array(NumberDataPoint).default([]) })
    .optional(),
  gauge: z
    .object({ dataPoints: z.array(NumberDataPoint).default([]) })
    .optional(),
})
/** Intermediate OTLP nesting level: a scope's array of {@link Metric}s. */
const ScopeMetrics = z.object({ metrics: z.array(Metric).default([]) })
/** Intermediate OTLP nesting level: a resource's array of {@link ScopeMetrics}. */
const ResourceMetrics = z.object({
  scopeMetrics: z.array(ScopeMetrics).default([]),
})
/**
 * Top-level Zod schema for an OTLP/HTTP metrics payload (the body Claude
 * Code's exporter POSTs to `/v1/metrics`). Mirrors the protobuf shape:
 * `resourceMetrics[].scopeMetrics[].metrics[]`. Used by the otel router
 * to validate before persisting via {@link insertMetricBatch}.
 */
export const OtlpMetricsPayload = z.object({
  resourceMetrics: z.array(ResourceMetrics).default([]),
})

// ---- Drop reasons ----

/**
 * Why a single OTLP record could not be persisted. Returned from
 * {@link insertLogBatch} and {@link insertMetricBatch} so callers can surface
 * not just *how many* but *why* events were dropped — the previous global
 * counter recorded only the count, leaving operators blind to root causes.
 */
export const DropReasonSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('schema_mismatch'), error: z.string() }),
  z.object({
    kind: z.literal('parse_error'),
    field: z.string(),
    error: z.string(),
  }),
  z.object({ kind: z.literal('insert_error'), error: z.string() }),
])
export type DropReason = z.infer<typeof DropReasonSchema>

export const InsertBatchResultSchema = z.object({
  inserted: z.number(),
  dropped: z.array(DropReasonSchema),
})
export type InsertBatchResult = z.infer<typeof InsertBatchResultSchema>

// ---- Pure parsing helpers ----

/**
 * Flatten an OTLP attribute array (`[{key, value: {stringValue: ...}}]`) into a
 * plain `Record<string, unknown>`. The OTLP spec encodes scalars as a
 * discriminated `AnyValue` — this picks the first present scalar in the order
 * `stringValue → boolValue → intValue → doubleValue`. Returns `null` for
 * attributes whose value matches none of those keys (defensive: real producers
 * sometimes emit empty objects).
 */
export function flattenAttributes(
  attributes: OtlpAttribute[],
): Record<string, unknown> {
  const flattened: Record<string, unknown> = {}
  for (const attribute of attributes) {
    const value = attribute.value
    let intParsed: number | undefined
    if (value.intValue !== undefined) {
      intParsed =
        typeof value.intValue === 'string'
          ? parseInt(value.intValue, 10)
          : value.intValue
    }
    flattened[attribute.key] =
      value.stringValue ?? value.boolValue ?? intParsed ?? value.doubleValue
  }
  return flattened
}

/**
 * Extract a printable string from an OTLP `body` field. The OTLP-JSON spec
 * encodes bodies as AnyValue — typically `{stringValue: "..."}`, sometimes
 * `{kvlistValue: {values: [...]}}` for structured payloads. Returns null when
 * the body is missing/empty so the caller can prefer attribute-derived data.
 */
export function extractBodyText(body: unknown): string | null {
  if (body == null) return null
  if (typeof body === 'string') return body || null
  if (typeof body !== 'object') return null
  const bodyObject = body as Record<string, unknown>
  if (typeof bodyObject.stringValue === 'string' && bodyObject.stringValue) {
    return bodyObject.stringValue
  }
  // kvlistValue / arrayValue: stringify so the user gets *something* readable
  if (bodyObject.kvlistValue || bodyObject.arrayValue) {
    try {
      return JSON.stringify(bodyObject.kvlistValue ?? bodyObject.arrayValue)
    } catch {
      return null
    }
  }
  return null
}

/**
 * Resolve an MCP server / tool name from already-flattened attributes. Tries
 * three sources in order, mirroring the historical inline behaviour of
 * {@link insertLogBatch}:
 *
 *  1. `tool_parameters` JSON drilling — when `tool.name` is the literal
 *     `'mcp_tool'` or `'mcp__'`, the real names live inside a JSON-encoded
 *     `tool_parameters` attribute.
 *  2. Direct `mcp_server_name` / `mcp_tool_name` attributes — emitted by some
 *     newer Claude Code builds without the wrapper attribute.
 *  3. The `mcp__<server>__<tool>` naming convention — parsed from `tool_name`
 *     when neither of the above produced a server.
 *
 * Returns `null` when all three sources fail to populate at least a server
 * name. Tool may be empty when the source only carried a server.
 */
export function parseMcpToolName(
  attributes: Record<string, unknown>,
): { server: string; tool: string } | null {
  const toolName = String(attributes['tool.name'] ?? attributes.tool_name ?? '')
  let server = ''
  let tool = ''

  if (toolName === 'mcp_tool' || toolName === 'mcp__') {
    const params = attributes.tool_parameters
    if (typeof params === 'string') {
      try {
        const parsed = JSON.parse(params) as Record<string, unknown>
        server = String(parsed.mcp_server_name ?? '')
        tool = String(parsed.mcp_tool_name ?? '')
      } catch {
        // fall through to direct-attribute lookup
      }
    }
    if (!server) server = String(attributes.mcp_server_name ?? '')
    if (!tool) tool = String(attributes.mcp_tool_name ?? '')
  }

  if (!server) {
    const split = splitMcpToolName(toolName)
    if (split) {
      server = split.server
      tool = split.tool
    }
  }

  if (!server) return null
  return { server, tool }
}

// ---- Per-record inserters ----

/**
 * Convert an OTLP `timeUnixNano` value (nanoseconds since epoch, as string or
 * number) into an ISO-8601 timestamp. Uses BigInt for the nanosecond math so
 * large values don't lose precision before the truncation to milliseconds.
 * Falls back to "now" when the source field is absent.
 */
function nanoToIso(nano: string | number | undefined): string {
  if (nano === undefined) return new Date().toISOString()
  const ns = typeof nano === 'string' ? BigInt(nano) : BigInt(Math.round(nano))
  const ms = Number(ns / 1_000_000n)
  return new Date(ms).toISOString()
}

/**
 * Param schema for the `otel_events` row insert. One named field per column;
 * all columns except `event_name`, `timestamp`, and `received_at` are
 * nullable because the OTLP parser produces `null` whenever the attribute
 * source is missing or unparseable. Matches the column order in the
 * `INSERT INTO otel_events` SQL inside {@link insertLogBatch}.
 */
const InsertOtelEventParams = z.object({
  event_name: z.string(),
  session_id: z.string().nullable(),
  prompt_id: z.string().nullable(),
  timestamp: z.iso.datetime(),
  model: z.string().nullable(),
  tool_name: z.string().nullable(),
  tool_success: z.number().nullable(),
  tool_duration_ms: z.number().nullable(),
  tool_error: z.string().nullable(),
  cost_usd: z.number().nullable(),
  api_duration_ms: z.number().nullable(),
  input_tokens: z.number().nullable(),
  output_tokens: z.number().nullable(),
  cache_read_tokens: z.number().nullable(),
  cache_create_tokens: z.number().nullable(),
  speed: z.string().nullable(),
  error_message: z.string().nullable(),
  status_code: z.string().nullable(),
  attempt_count: z.number().nullable(),
  skill_name: z.string().nullable(),
  skill_source: z.string().nullable(),
  prompt_length: z.number().nullable(),
  decision: z.string().nullable(),
  decision_source: z.string().nullable(),
  request_id: z.string().nullable(),
  tool_result_size_bytes: z.number().nullable(),
  mcp_server_scope: z.string().nullable(),
  plugin_name: z.string().nullable(),
  plugin_version: z.string().nullable(),
  marketplace_name: z.string().nullable(),
  install_trigger: z.string().nullable(),
  mcp_server_name: z.string().nullable(),
  mcp_tool_name: z.string().nullable(),
  received_at: z.iso.datetime(),
})
type InsertOtelEventRow = z.infer<typeof InsertOtelEventParams>

/**
 * Persist one OTLP/HTTP logs payload — validates against
 * {@link OtlpLogsPayload}, normalises the nested resource/scope/log
 * shape into flat `otel_events` rows, and inserts them in a single
 * `execWrite` transaction. Returns the row count + any drop reasons
 * surfaced during normalisation so the otel router can report them
 * in `/api/system/health`.
 */
export function insertLogBatch(
  db: SqliteAdapter,
  payload: unknown,
): InsertBatchResult {
  const parsed = OtlpLogsPayload.safeParse(payload)
  if (!parsed.success) {
    return {
      inserted: 0,
      dropped: [{ kind: 'schema_mismatch', error: parsed.error.message }],
    }
  }

  const insertOtelEvent = defineWrite({
    db,
    params: InsertOtelEventParams,
    sql: `
      INSERT INTO otel_events (
        event_name, session_id, prompt_id, timestamp, model, tool_name,
        tool_success, tool_duration_ms, tool_error, cost_usd, api_duration_ms,
        input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
        speed, error_message, status_code, attempt_count, skill_name,
        skill_source, prompt_length, decision, decision_source, request_id,
        tool_result_size_bytes, mcp_server_scope, plugin_name, plugin_version,
        marketplace_name, install_trigger, mcp_server_name, mcp_tool_name,
        received_at
      ) VALUES (
        $event_name, $session_id, $prompt_id, $timestamp, $model, $tool_name,
        $tool_success, $tool_duration_ms, $tool_error, $cost_usd, $api_duration_ms,
        $input_tokens, $output_tokens, $cache_read_tokens, $cache_create_tokens,
        $speed, $error_message, $status_code, $attempt_count, $skill_name,
        $skill_source, $prompt_length, $decision, $decision_source, $request_id,
        $tool_result_size_bytes, $mcp_server_scope, $plugin_name, $plugin_version,
        $marketplace_name, $install_trigger, $mcp_server_name, $mcp_tool_name,
        $received_at
      )
    `,
  })

  const now = new Date().toISOString()
  const dropped: DropReason[] = []
  let inserted = 0

  execWrite(db, () => {
    for (const resourceLogs of parsed.data.resourceLogs) {
      for (const scopeLogs of resourceLogs.scopeLogs) {
        for (const record of scopeLogs.logRecords) {
          const prepared = parseLogRecord(record, now)
          if ('kind' in prepared) {
            dropped.push(prepared)
            continue
          }
          try {
            insertOtelEvent.run(prepared.row)
            inserted++
          } catch (err) {
            dropped.push({ kind: 'insert_error', error: errorMessage(err) })
          }
        }
      }
    }
  })

  const result = { inserted, dropped }
  if (dropped.length > 0) {
    logger.warn(
      { inserted, dropped: dropped.length },
      'otlp log batch: records dropped',
    )
  } else {
    logger.debug({ inserted }, 'otlp log batch inserted')
  }
  return result
}

/** A successfully parsed log record, ready to insert into `otel_events`. */
type PreparedRow = { row: InsertOtelEventRow }
/** Result of parsing one log record: either a {@link PreparedRow} or a {@link DropReason} explaining why it was discarded. */
type RecordOutcome = PreparedRow | DropReason

/**
 * Convert a single OTLP `LogRecord` into the positional argument tuple expected
 * by the `otel_events` insert statement, or a {@link DropReason} explaining
 * why the record could not be parsed.
 */
/**
 * Coerce an OTLP boolean-shaped attribute to 1 / 0 / null. Claude Code v2.1.x
 * emits `success` as a string `"true"` / `"false"`; older clients and other
 * OTLP producers may send a native boolean under `tool.success`. The string
 * form needs literal comparison because `Boolean("false")` is `true` (any
 * non-empty string is truthy).
 */
function coerceOtlpBool(value: unknown): number | null {
  if (value === true || value === 'true') return 1
  if (value === false || value === 'false') return 0
  return null
}

/**
 * Convert a single OTLP {@link LogRecord} into a {@link PreparedRow} for the
 * `otel_events` insert, or a {@link DropReason} when the record can't be
 * mapped to an event. Total (never throws): attribute parsing uses safeParse
 * and the helpers it calls are pure, so a malformed record yields a drop
 * reason rather than aborting the whole batch.
 */
function parseLogRecord(
  record: z.infer<typeof LogRecord>,
  receivedAt: string,
): RecordOutcome {
  // OtlpAttributesSchema.safeParse and flattenAttributes are both total —
  // safeParse returns a result rather than throwing, and flattenAttributes
  // is a pure loop over already-validated data. No try-catch needed here.
  const parsedAttrs = OtlpAttributesSchema.safeParse(record.attributes)
  const attributes = parsedAttrs.success
    ? flattenAttributes(parsedAttrs.data)
    : {}

  let timestamp: string
  try {
    timestamp = nanoToIso(record.timeUnixNano ?? record.observedTimeUnixNano)
  } catch (err) {
    return {
      kind: 'parse_error',
      field: 'timeUnixNano',
      error: errorMessage(err),
    }
  }

  // OTLP log records can carry the human-readable message in `body`
  // (per spec: `body.stringValue` for plain strings, `body.kvlistValue`
  // for structured payloads). Claude Code's `internal_error` and
  // `api_error` events put the message there rather than in an
  // attribute — without this extraction, error_message is always null.
  const bodyText = extractBodyText(record.body)
  const mcp = parseMcpToolName(attributes)
  const toolName = String(attributes['tool.name'] ?? attributes.tool_name ?? '')

  const row: InsertOtelEventRow = {
    event_name: String(attributes['event.name'] ?? attributes.event_name ?? ''),
    session_id:
      String(attributes['session.id'] ?? attributes.session_id ?? '') || null,
    prompt_id:
      String(attributes['prompt.id'] ?? attributes.prompt_id ?? '') || null,
    timestamp,
    model: String(attributes.model ?? '') || null,
    tool_name: toolName || null,
    // Claude Code v2.1.x emits `success` (flat string), not `tool.success`;
    // the bool-coerce helper handles both shapes and the literal-string form
    // ("false" being truthy as a string had previously been a silent bug).
    tool_success: coerceOtlpBool(
      attributes['tool.success'] ??
        attributes.tool_success ??
        attributes.success,
    ),
    // Same drift: Claude sends `duration_ms` (flat) on tool_result events.
    tool_duration_ms:
      Number(
        attributes['tool.duration_ms'] ??
          attributes.tool_duration_ms ??
          attributes.duration_ms ??
          NaN,
      ) || null,
    tool_error:
      String(attributes['tool.error'] ?? attributes.tool_error ?? '') || null,
    cost_usd: Number(attributes.cost_usd ?? NaN) || null,
    api_duration_ms:
      Number(
        attributes['api.duration_ms'] ?? attributes.api_duration_ms ?? NaN,
      ) || null,
    input_tokens: Number(attributes.input_tokens ?? NaN) || null,
    output_tokens: Number(attributes.output_tokens ?? NaN) || null,
    cache_read_tokens:
      Number(attributes.cache_read_input_tokens ?? NaN) || null,
    cache_create_tokens:
      Number(attributes.cache_creation_input_tokens ?? NaN) || null,
    speed: String(attributes.speed ?? '') || null,
    error_message:
      String(attributes['error.message'] ?? attributes.error_message ?? '') ||
      bodyText,
    status_code:
      String(attributes['http.status_code'] ?? attributes.status_code ?? '') ||
      null,
    attempt_count: Number(attributes.attempt_count ?? NaN) || null,
    skill_name:
      String(attributes['skill.name'] ?? attributes.skill_name ?? '') || null,
    skill_source:
      String(attributes['skill.source'] ?? attributes.skill_source ?? '') ||
      null,
    prompt_length:
      Number(attributes['prompt.length'] ?? attributes.prompt_length ?? NaN) ||
      null,
    // Claude tool_decision events send `decision_type` rather than `decision`.
    decision:
      String(attributes.decision ?? attributes.decision_type ?? '') || null,
    decision_source:
      String(
        attributes['decision.source'] ?? attributes.decision_source ?? '',
      ) || null,
    request_id:
      String(attributes['request.id'] ?? attributes.request_id ?? '') || null,
    tool_result_size_bytes:
      Number(attributes.tool_result_size_bytes ?? NaN) || null,
    mcp_server_scope: String(attributes.mcp_server_scope ?? '') || null,
    plugin_name:
      String(attributes['plugin.name'] ?? attributes.plugin_name ?? '') || null,
    plugin_version:
      String(attributes['plugin.version'] ?? attributes.plugin_version ?? '') ||
      null,
    marketplace_name:
      String(
        attributes['marketplace.name'] ?? attributes.marketplace_name ?? '',
      ) || null,
    install_trigger: String(attributes.install_trigger ?? '') || null,
    mcp_server_name: mcp?.server || null,
    mcp_tool_name: mcp?.tool || null,
    received_at: receivedAt,
  }

  return { row }
}

/**
 * Param schema for the `otel_metrics` row insert — one named field per column.
 * session_id and model are nullable because not every metric data point
 * carries those attributes.
 */
const InsertOtelMetricParams = z.object({
  metric_name: z.string(),
  metric_type: z.string(),
  value: z.number(),
  session_id: z.string().nullable(),
  model: z.string().nullable(),
  timestamp: z.iso.datetime(),
})

/**
 * Persist one OTLP/HTTP metrics payload — validates against
 * {@link OtlpMetricsPayload}, expands each metric's data points into
 * one `otel_metrics` row per point, and inserts in a single
 * `execWrite` transaction. Mirror of {@link insertLogBatch} for the
 * metrics path.
 */
export function insertMetricBatch(
  db: SqliteAdapter,
  payload: unknown,
): InsertBatchResult {
  const parsed = OtlpMetricsPayload.safeParse(payload)
  if (!parsed.success) {
    return {
      inserted: 0,
      dropped: [{ kind: 'schema_mismatch', error: parsed.error.message }],
    }
  }

  const insertOtelMetric = defineWrite({
    db,
    params: InsertOtelMetricParams,
    sql: `
      INSERT INTO otel_metrics (metric_name, metric_type, value, session_id, model, timestamp)
      VALUES ($metric_name, $metric_type, $value, $session_id, $model, $timestamp)
    `,
  })

  const dropped: DropReason[] = []
  let inserted = 0

  execWrite(db, () => {
    for (const resourceMetrics of parsed.data.resourceMetrics) {
      for (const scopeMetrics of resourceMetrics.scopeMetrics) {
        for (const metric of scopeMetrics.metrics) {
          const dataPoints = [
            ...(metric.sum?.dataPoints ?? []),
            ...(metric.gauge?.dataPoints ?? []),
          ]
          const metricType = metric.sum ? 'counter' : 'gauge'
          for (const dataPoint of dataPoints) {
            try {
              const parsedAttrs = OtlpAttributesSchema.safeParse(
                dataPoint.attributes,
              )
              const attributes = parsedAttrs.success
                ? flattenAttributes(parsedAttrs.data)
                : {}
              const timestamp = nanoToIso(dataPoint.timeUnixNano)
              let asIntParsed = NaN
              if (dataPoint.asInt !== undefined) {
                asIntParsed =
                  typeof dataPoint.asInt === 'string'
                    ? parseInt(dataPoint.asInt, 10)
                    : dataPoint.asInt
              }
              const value = dataPoint.asDouble ?? asIntParsed
              if (Number.isNaN(value)) {
                dropped.push({
                  kind: 'parse_error',
                  field: 'value',
                  error: 'NaN',
                })
                continue
              }
              insertOtelMetric.run({
                metric_name: metric.name,
                metric_type: metricType,
                value,
                session_id:
                  String(
                    attributes['session.id'] ?? attributes.session_id ?? '',
                  ) || null,
                model: String(attributes.model ?? '') || null,
                timestamp,
              })
              inserted++
            } catch (err) {
              dropped.push({ kind: 'insert_error', error: errorMessage(err) })
            }
          }
        }
      }
    }
  })

  const metricResult = { inserted, dropped }
  if (dropped.length > 0) {
    logger.warn(
      { inserted, dropped: dropped.length },
      'otlp metric batch: records dropped',
    )
  } else {
    logger.debug({ inserted }, 'otlp metric batch inserted')
  }
  return metricResult
}

// ---- system_state persistence ----

/**
 * Schema for the JSON blob persisted to `system_state.last_otlp_ingest` after
 * each `POST /v1/logs` or `POST /v1/metrics` call. Surfaced to operators via
 * `GET /api/system/sync-status` so drop reasons are observable without tail-
 * grepping the server logs.
 */
export const LastOtlpIngestSchema = z.object({
  at: z.string(),
  kind: z.enum(['logs', 'metrics']),
  inserted: z.number(),
  dropped_count: z.number(),
  drop_reasons: z.array(DropReasonSchema),
})
export type LastOtlpIngest = z.infer<typeof LastOtlpIngestSchema>

/**
 * system_state key under which the most recent ingest summary is persisted, so
 * the dashboard can show ingest health after a restart without tailing logs.
 */
const LAST_OTLP_INGEST_KEY = 'last_otlp_ingest'

/**
 * Persist the most recent OTLP ingest result. Replaces the previous module-
 * level `otelDropsTotal` counter with a per-batch record that survives process
 * restarts and carries the discriminated drop reasons.
 */
export function recordLastOtlpIngest(
  db: SqliteAdapter,
  ingest: LastOtlpIngest,
): void {
  const upsertLastOtlpIngest = defineWrite({
    db,
    params: z.object({
      key: z.string(),
      value: z.string(),
      updated_at: z.iso.datetime(),
    }),
    sql: 'INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES ($key, $value, $updated_at)',
  })
  upsertLastOtlpIngest.runInTransaction({
    key: LAST_OTLP_INGEST_KEY,
    value: JSON.stringify(ingest),
    updated_at: ingest.at,
  })
}

const LastOtlpValueRowSchema = z.object({ value: z.string().nullable() })

/**
 * Read the `system_state.last_otlp_ingest` blob and validate it against
 * {@link LastOtlpIngestSchema}. Returns `null` when no batch has been ingested
 * yet or when the stored JSON fails validation (e.g. shape drift across
 * versions).
 */
export function readLastOtlpIngest(db: SqliteAdapter): LastOtlpIngest | null {
  const findLastOtlpIngestRow = defineQuery({
    db,
    params: z.object({ key: z.string() }),
    result: LastOtlpValueRowSchema,
    sql: 'SELECT value FROM system_state WHERE key = $key',
  })
  const row = findLastOtlpIngestRow.one({ key: LAST_OTLP_INGEST_KEY })
  if (!row?.value) return null
  try {
    const parsed = LastOtlpIngestSchema.safeParse(JSON.parse(row.value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
