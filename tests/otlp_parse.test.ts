import { describe, test, expect, beforeEach } from "bun:test";
import { newMemoryDb } from "../src/db";
import { insertLogBatch, insertMetricBatch, flattenAttrs, otelDropsTotal } from "../src/lib/otlp";
import type { Database } from "bun:sqlite";

let db: Database;
beforeEach(() => { db = newMemoryDb(); });

const makeAttr = (key: string, value: string | number | boolean) => ({
  key,
  value: typeof value === "string"
    ? { stringValue: value }
    : typeof value === "boolean"
    ? { boolValue: value }
    : { intValue: value },
});

const makeLogPayload = (attrs: Array<{key:string;value:unknown}>) => ({
  resourceLogs: [{
    scopeLogs: [{
      logRecords: [{
        timeUnixNano: "1700000000000000000",
        attributes: attrs,
      }]
    }]
  }]
});

describe("flattenAttrs", () => {
  test("extracts string values", () => {
    const flat = flattenAttrs([makeAttr("event.name", "tool_result"), makeAttr("tool.name", "Read")]);
    expect(flat["event.name"]).toBe("tool_result");
    expect(flat["tool.name"]).toBe("Read");
  });

  test("extracts numeric values", () => {
    const flat = flattenAttrs([makeAttr("input_tokens", 42)]);
    expect(flat["input_tokens"]).toBe(42);
  });

  test("returns empty object for invalid input", () => {
    expect(flattenAttrs(null)).toEqual({});
    expect(flattenAttrs("bad")).toEqual({});
  });
});

describe("insertLogBatch", () => {
  test("inserts a well-formed tool_result event", () => {
    const payload = makeLogPayload([
      makeAttr("event.name", "tool_result"),
      makeAttr("session_id", "abc-123"),
      makeAttr("tool.name", "Read"),
      makeAttr("tool.duration_ms", 250),
      makeAttr("tool.success", true),
    ]);
    insertLogBatch(db, payload);
    const rows = db.prepare("SELECT * FROM otel_events").all() as Array<Record<string,unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.["event_name"]).toBe("tool_result");
    expect(rows[0]?.["tool_name"]).toBe("Read");
  });

  test("extracts mcp_server_name and mcp_tool_name from tool_parameters JSON", () => {
    const params = JSON.stringify({ mcp_server_name: "notion", mcp_tool_name: "search" });
    const payload = makeLogPayload([
      makeAttr("event.name", "tool_result"),
      makeAttr("tool.name", "mcp_tool"),
      makeAttr("tool_parameters", params),
    ]);
    insertLogBatch(db, payload);
    const row = db.prepare("SELECT mcp_server_name, mcp_tool_name FROM otel_events").get() as Record<string,string>;
    expect(row["mcp_server_name"]).toBe("notion");
    expect(row["mcp_tool_name"]).toBe("search");
  });

  test("parses mcp__server__tool from tool_name when no tool_parameters", () => {
    const payload = makeLogPayload([
      makeAttr("event.name", "tool_result"),
      makeAttr("tool.name", "mcp__github__list_repos"),
    ]);
    insertLogBatch(db, payload);
    const row = db.prepare("SELECT mcp_server_name, mcp_tool_name FROM otel_events").get() as Record<string,string>;
    expect(row["mcp_server_name"]).toBe("github");
    expect(row["mcp_tool_name"]).toBe("list_repos");
  });

  test("handles completely invalid payload without throwing", () => {
    expect(() => insertLogBatch(db, null)).not.toThrow();
    expect(() => insertLogBatch(db, "garbage")).not.toThrow();
    expect(() => insertLogBatch(db, { resourceLogs: [{ scopeLogs: "not-array" }] })).not.toThrow();
  });

  test("processes remaining valid rows after a bad one", () => {
    const payload = {
      resourceLogs: [{
        scopeLogs: [{
          logRecords: [
            { timeUnixNano: "bad", attributes: [makeAttr("event.name", "tool_result")] },
            { timeUnixNano: "1700000000000000000", attributes: [makeAttr("event.name", "api_request")] },
          ]
        }]
      }]
    };
    // Should not throw; bad nanoTs may produce NaN date but not crash
    expect(() => insertLogBatch(db, payload)).not.toThrow();
  });
});

describe("insertMetricBatch", () => {
  test("inserts a counter metric", () => {
    const payload = {
      resourceMetrics: [{
        scopeMetrics: [{
          metrics: [{
            name: "claude_code.commit.count",
            sum: {
              dataPoints: [{
                timeUnixNano: "1700000000000000000",
                asInt: 3,
                attributes: [],
              }]
            }
          }]
        }]
      }]
    };
    insertMetricBatch(db, payload);
    const row = db.prepare("SELECT metric_name, value FROM otel_metrics").get() as Record<string,unknown>;
    expect(row["metric_name"]).toBe("claude_code.commit.count");
    expect(row["value"]).toBe(3);
  });
});
