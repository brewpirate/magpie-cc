import { z } from "zod";
import type { Database } from "bun:sqlite";
import { execWrite } from "../db";

// Global drop counter — reset on process start, exposed via /api/system/health
export let otelDropsTotal = 0;

// ---- OTLP/HTTP JSON structure ----
// attributes is [{key, value: {stringValue | intValue | boolValue | doubleValue}}]
const OtlpAnyValue = z.object({
  stringValue: z.string().optional(),
  intValue: z.union([z.number(), z.string()]).optional(),
  boolValue: z.boolean().optional(),
  doubleValue: z.number().optional(),
});
const OtlpAttribute = z.object({ key: z.string(), value: OtlpAnyValue });
const OtlpAttributes = z.array(OtlpAttribute);

/** Flatten [{key, value: {stringValue: ...}}] → Record<string, string | number | boolean> */
export function flattenAttrs(raw: unknown): Record<string, unknown> {
  const parsed = OtlpAttributes.safeParse(raw);
  if (!parsed.success) return {};
  const out: Record<string, unknown> = {};
  for (const a of parsed.data) {
    const v = a.value;
    out[a.key] =
      v.stringValue ??
      v.boolValue ??
      (v.intValue !== undefined
        ? typeof v.intValue === "string"
          ? parseInt(v.intValue, 10)
          : v.intValue
        : undefined) ??
      v.doubleValue;
  }
  return out;
}

// LogRecord inside a scopeLogs array
const LogRecord = z.object({
  timeUnixNano: z.union([z.string(), z.number()]).optional(),
  observedTimeUnixNano: z.union([z.string(), z.number()]).optional(),
  attributes: z.unknown().optional(),
  body: z.unknown().optional(),
});

const ScopeLogs = z.object({ logRecords: z.array(LogRecord).default([]) });
const ResourceLogs = z.object({ scopeLogs: z.array(ScopeLogs).default([]) });
export const OtlpLogsPayload = z.object({
  resourceLogs: z.array(ResourceLogs).default([]),
});

// Metrics
const NumberDataPoint = z.object({
  timeUnixNano: z.union([z.string(), z.number()]).optional(),
  asDouble: z.number().optional(),
  asInt: z.union([z.number(), z.string()]).optional(),
  attributes: z.unknown().optional(),
});
const Metric = z.object({
  name: z.string(),
  sum: z
    .object({ dataPoints: z.array(NumberDataPoint).default([]) })
    .optional(),
  gauge: z
    .object({ dataPoints: z.array(NumberDataPoint).default([]) })
    .optional(),
});
const ScopeMetrics = z.object({ metrics: z.array(Metric).default([]) });
const ResourceMetrics = z.object({
  scopeMetrics: z.array(ScopeMetrics).default([]),
});
export const OtlpMetricsPayload = z.object({
  resourceMetrics: z.array(ResourceMetrics).default([]),
});

// ---- Per-record inserters ----

function nanoToIso(nano: string | number | undefined): string {
  if (nano === undefined) return new Date().toISOString();
  const ns = typeof nano === "string" ? BigInt(nano) : BigInt(Math.round(nano));
  const ms = Number(ns / 1_000_000n);
  return new Date(ms).toISOString();
}

/**
 * Extract a printable string from an OTLP `body` field. The OTLP-JSON spec
 * encodes bodies as AnyValue — typically `{stringValue: "..."}`, sometimes
 * `{kvlistValue: {values: [...]}}` for structured payloads. Returns null when
 * the body is missing/empty so the caller can prefer attribute-derived data.
 */
function extractBodyText(body: unknown): string | null {
  if (body == null) return null;
  if (typeof body === "string") return body || null;
  if (typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.stringValue === "string" && b.stringValue) return b.stringValue;
  // kvlistValue / arrayValue: stringify so the user gets *something* readable
  if (b.kvlistValue || b.arrayValue) {
    try {
      return JSON.stringify(b.kvlistValue ?? b.arrayValue);
    } catch {
      return null;
    }
  }
  return null;
}

export function insertLogBatch(db: Database, payload: unknown): void {
  const parsed = OtlpLogsPayload.safeParse(payload);
  if (!parsed.success) {
    otelDropsTotal++;
    console.warn("[otel] bad logs payload:", parsed.error.issues[0]);
    return;
  }

  const stmt = db.prepare(`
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
      ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
    )
  `);

  const now = new Date().toISOString();

  execWrite(db, () => {
    for (const rl of parsed.data.resourceLogs) {
      for (const sl of rl.scopeLogs) {
        for (const rec of sl.logRecords) {
          try {
            const attrs = flattenAttrs(rec.attributes);
            const ts = nanoToIso(
              rec.timeUnixNano ?? rec.observedTimeUnixNano
            );

            // OTLP log records can carry the human-readable message in `body`
            // (per spec: `body.stringValue` for plain strings, `body.kvlistValue`
            // for structured payloads). Claude Code's `internal_error` and
            // `api_error` events put the message there rather than in an
            // attribute — without this extraction, error_message is always null.
            const bodyText = extractBodyText(rec.body);

            // For mcp_tool events with tool_parameters, drill into JSON
            let mcpServer: string | null = null;
            let mcpTool: string | null = null;
            const toolName = String(attrs["tool.name"] ?? attrs["tool_name"] ?? "");
            if (toolName === "mcp_tool" || toolName === "mcp__") {
              const params = attrs["tool_parameters"];
              if (typeof params === "string") {
                try {
                  const p = JSON.parse(params) as Record<string, unknown>;
                  mcpServer = String(p["mcp_server_name"] ?? "");
                  mcpTool = String(p["mcp_tool_name"] ?? "");
                } catch {}
              }
              // Also try direct attributes
              if (!mcpServer) mcpServer = String(attrs["mcp_server_name"] ?? "") || null;
              if (!mcpTool) mcpTool = String(attrs["mcp_tool_name"] ?? "") || null;
            }
            // Fallback: parse mcp__<server>__<tool> from tool_name
            if (!mcpServer && toolName.startsWith("mcp__")) {
              const parts = toolName.split("__");
              mcpServer = parts[1] ?? null;
              mcpTool = parts.slice(2).join("__") || null;
            }

            stmt.run(
              String(attrs["event.name"] ?? attrs["event_name"] ?? ""),
              String(attrs["session.id"] ?? attrs["session_id"] ?? "") || null,
              String(attrs["prompt.id"] ?? attrs["prompt_id"] ?? "") || null,
              ts,
              String(attrs["model"] ?? "") || null,
              toolName || null,
              attrs["tool.success"] != null
                ? attrs["tool.success"]
                  ? 1
                  : 0
                : null,
              Number(attrs["tool.duration_ms"] ?? attrs["tool_duration_ms"] ?? NaN) || null,
              String(attrs["tool.error"] ?? attrs["tool_error"] ?? "") || null,
              Number(attrs["cost_usd"] ?? NaN) || null,
              Number(attrs["api.duration_ms"] ?? attrs["api_duration_ms"] ?? NaN) || null,
              Number(attrs["input_tokens"] ?? NaN) || null,
              Number(attrs["output_tokens"] ?? NaN) || null,
              Number(attrs["cache_read_input_tokens"] ?? NaN) || null,
              Number(attrs["cache_creation_input_tokens"] ?? NaN) || null,
              String(attrs["speed"] ?? "") || null,
              String(attrs["error.message"] ?? attrs["error_message"] ?? "") || bodyText,
              String(attrs["http.status_code"] ?? attrs["status_code"] ?? "") || null,
              Number(attrs["attempt_count"] ?? NaN) || null,
              String(attrs["skill.name"] ?? attrs["skill_name"] ?? "") || null,
              String(attrs["skill.source"] ?? attrs["skill_source"] ?? "") || null,
              Number(attrs["prompt.length"] ?? attrs["prompt_length"] ?? NaN) || null,
              String(attrs["decision"] ?? "") || null,
              String(attrs["decision.source"] ?? attrs["decision_source"] ?? "") || null,
              String(attrs["request.id"] ?? attrs["request_id"] ?? "") || null,
              Number(attrs["tool_result_size_bytes"] ?? NaN) || null,
              String(attrs["mcp_server_scope"] ?? "") || null,
              String(attrs["plugin.name"] ?? attrs["plugin_name"] ?? "") || null,
              String(attrs["plugin.version"] ?? attrs["plugin_version"] ?? "") || null,
              String(attrs["marketplace.name"] ?? attrs["marketplace_name"] ?? "") || null,
              String(attrs["install_trigger"] ?? "") || null,
              mcpServer,
              mcpTool,
              now
            );
          } catch (err) {
            otelDropsTotal++;
            console.warn("[otel] dropped log record:", (err as Error).message);
          }
        }
      }
    }
  });
}

export function insertMetricBatch(db: Database, payload: unknown): void {
  const parsed = OtlpMetricsPayload.safeParse(payload);
  if (!parsed.success) {
    otelDropsTotal++;
    console.warn("[otel] bad metrics payload:", parsed.error.issues[0]);
    return;
  }

  const stmt = db.prepare(`
    INSERT INTO otel_metrics (metric_name, metric_type, value, session_id, model, timestamp)
    VALUES (?,?,?,?,?,?)
  `);

  execWrite(db, () => {
    for (const rm of parsed.data.resourceMetrics) {
      for (const sm of rm.scopeMetrics) {
        for (const metric of sm.metrics) {
          const dataPoints = [
            ...(metric.sum?.dataPoints ?? []),
            ...(metric.gauge?.dataPoints ?? []),
          ];
          const metricType = metric.sum ? "counter" : "gauge";
          for (const dp of dataPoints) {
            try {
              const attrs = flattenAttrs(dp.attributes);
              const ts = nanoToIso(dp.timeUnixNano);
              const value =
                dp.asDouble ??
                (dp.asInt !== undefined
                  ? typeof dp.asInt === "string"
                    ? parseInt(dp.asInt, 10)
                    : dp.asInt
                  : NaN);
              if (isNaN(value)) {
                otelDropsTotal++;
                continue;
              }
              stmt.run(
                metric.name,
                metricType,
                value,
                String(attrs["session.id"] ?? attrs["session_id"] ?? "") || null,
                String(attrs["model"] ?? "") || null,
                ts
              );
            } catch (err) {
              otelDropsTotal++;
              console.warn("[otel] dropped metric point:", (err as Error).message);
            }
          }
        }
      }
    }
  });
}
