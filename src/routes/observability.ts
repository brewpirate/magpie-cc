import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Database } from "bun:sqlite";
import { parseRange } from "../lib/daybucket";

const RQ = z.object({ range: z.enum(["today", "7d", "30d"]).optional().default("7d") });

function dayFilter(range: string, col = "timestamp") {
  return range === "today"
    ? `DATE(${col},'localtime') = DATE('now','localtime')`
    : range === "7d"
    ? `DATE(${col},'localtime') >= DATE('now','-6 days','localtime')`
    : `DATE(${col},'localtime') >= DATE('now','-29 days','localtime')`;
}

const getTokens = createRoute({
  method: "get", path: "/usage/tokens", tags: ["Observability"], summary: "Daily token breakdown by model + source",
  request: { query: RQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            totals: z.record(z.number().nullable()),
            daily: z.array(z.object({ date: z.string(), model: z.string(), source: z.string(), input_tokens: z.number(), output_tokens: z.number(), cache_read_tokens: z.number(), cache_create_tokens: z.number() })),
          }),
        },
      },
      description: "OK",
    },
  },
});

const getCache = createRoute({
  method: "get", path: "/usage/cache", tags: ["Observability"], summary: "Cache efficiency + daily trend",
  request: { query: RQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            hit_rate: z.number(),
            low_sample: z.boolean(),
            billable_tokens: z.number(),
            daily: z.array(z.object({ date: z.string(), hit_rate: z.number(), billable_tokens: z.number() })),
          }),
        },
      },
      description: "OK",
    },
  },
});

const getToolLatency = createRoute({
  method: "get", path: "/tools/latency", tags: ["Observability"], summary: "Per-tool p50/p95/max/error-rate",
  request: { query: RQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            tools: z.array(z.object({ tool_name: z.string(), call_count: z.number(), p50_ms: z.number().nullable(), p95_ms: z.number().nullable(), max_ms: z.number().nullable(), error_rate: z.number() })),
          }),
        },
      },
      description: "OK",
    },
  },
});

const getHookActivity = createRoute({
  method: "get", path: "/hooks/activity", tags: ["Observability"], summary: "Hook execution activity by day",
  request: { query: RQ },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ totalFires: z.number(), daily: z.array(z.record(z.unknown())) }) } },
      description: "OK",
    },
  },
});

const getByProject = createRoute({
  method: "get", path: "/sessions/by-project", tags: ["Observability"], summary: "Sessions grouped by project (cwd)",
  request: { query: RQ },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ projects: z.array(z.object({ cwd: z.string(), session_count: z.number(), effective_tokens: z.number().nullable(), tool_count: z.number().nullable() })) }) } },
      description: "OK",
    },
  },
});

const getAgentFanout = createRoute({
  method: "get", path: "/tools/agent-fanout", tags: ["Observability"], summary: "Sessions that used the Agent tool",
  request: { query: RQ },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ sessions: z.array(z.object({ session_id: z.string(), title: z.string().nullable(), agent_calls: z.number() })) }) } },
      description: "OK",
    },
  },
});

const getEditDecisions = createRoute({
  method: "get", path: "/tools/edit-decisions", tags: ["Observability"], summary: "Edit/Write tool accept-rate from tool_decision events",
  request: { query: RQ },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ total: z.number(), accepted: z.number(), accept_rate: z.number().nullable(), low_sample: z.boolean(), by_tool: z.array(z.record(z.unknown())) }) } },
      description: "OK",
    },
  },
});

const getProductivity = createRoute({
  method: "get", path: "/activity/productivity", tags: ["Observability"], summary: "OTEL commit/PR/LOC counters",
  request: { query: RQ },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ totals: z.record(z.number()), daily: z.array(z.record(z.unknown())) }) } },
      description: "OK",
    },
  },
});

const getPressure = createRoute({
  method: "get", path: "/system/pressure", tags: ["Observability"], summary: "Retry exhaustion, compactions, recent API errors",
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            retry_exhaustion_count: z.number(),
            retry_threshold: z.number(),
            compaction_count: z.number(),
            recent_api_errors: z.array(z.record(z.unknown())),
          }),
        },
      },
      description: "OK",
    },
  },
});

const getAttention = createRoute({
  method: "get", path: "/attention", tags: ["Observability"], summary: "Aggregated attention / alert feed",
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ issues: z.array(z.object({ type: z.string(), message: z.string() })), all_clear: z.boolean() }) } },
      description: "OK",
    },
  },
});

export function observabilityRouter(db: Database) {
  const app = new OpenAPIHono();

  app.openapi(getTokens, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = range === "today" ? "date = DATE('now','localtime')" : range === "7d" ? "date >= DATE('now','-6 days','localtime')" : "date >= DATE('now','-29 days','localtime')";
    const daily = db.prepare(`SELECT date, model, source, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_create_tokens) AS cache_create_tokens FROM token_usage WHERE ${df} GROUP BY date, model, source ORDER BY date DESC, model`).all() as { date: string; model: string; source: string; input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_create_tokens: number }[];
    const totals = db.prepare(`SELECT SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_create_tokens) AS cache_create_tokens FROM token_usage WHERE ${df}`).get() as Record<string, number | null>;
    return c.json({ totals, daily }, 200);
  });

  app.openapi(getCache, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = range === "today" ? "date = DATE('now','localtime')" : range === "7d" ? "date >= DATE('now','-6 days','localtime')" : "date >= DATE('now','-29 days','localtime')";
    const t = db.prepare(`SELECT SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${df}`).get() as { input: number; cache_read: number; cache_create: number };
    const billable = (t.input ?? 0) + (t.cache_read ?? 0) + (t.cache_create ?? 0);
    const daily = (db.prepare(`SELECT date, SUM(input_tokens) AS input, SUM(cache_read_tokens) AS cache_read, SUM(cache_create_tokens) AS cache_create FROM token_usage WHERE ${df} GROUP BY date ORDER BY date`).all() as Array<{ date: string; input: number; cache_read: number; cache_create: number }>)
      .map((d) => { const b = (d.input ?? 0) + (d.cache_read ?? 0) + (d.cache_create ?? 0); return { date: d.date, hit_rate: b > 0 ? (d.cache_read ?? 0) / b : 0, billable_tokens: b }; });
    return c.json({ hit_rate: billable > 0 ? (t.cache_read ?? 0) / billable : 0, low_sample: billable < 10_000, billable_tokens: billable, daily }, 200);
  });

  app.openapi(getToolLatency, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = dayFilter(range, "ts");
    const tools = db.prepare(`SELECT tool_name, COUNT(*) AS call_count, MAX(duration_ms) AS max_ms, SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS error_count FROM tool_calls WHERE duration_ms IS NOT NULL AND ${df} GROUP BY tool_name`).all() as Array<{ tool_name: string; call_count: number; max_ms: number; error_count: number }>;
    const result = tools.map((t) => {
      const durations = (db.prepare(`SELECT duration_ms FROM tool_calls WHERE tool_name=? AND duration_ms IS NOT NULL AND ${df} ORDER BY duration_ms`).all(t.tool_name) as Array<{ duration_ms: number }>).map((r) => r.duration_ms);
      return { tool_name: t.tool_name, call_count: t.call_count, p50_ms: durations[Math.floor(durations.length * 0.5)] ?? null, p95_ms: durations[Math.min(Math.floor(durations.length * 0.95), durations.length - 1)] ?? null, max_ms: t.max_ms, error_rate: t.call_count > 0 ? t.error_count / t.call_count : 0 };
    });
    return c.json({ tools: result.sort((a, b) => (b.p95_ms ?? 0) - (a.p95_ms ?? 0)) }, 200);
  });

  app.openapi(getHookActivity, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = dayFilter(range);
    const daily = db.prepare(`SELECT tool_name AS hook_name, DATE(timestamp,'localtime') AS date, COUNT(*) AS fires FROM otel_events WHERE event_name='hook_execution_start' AND ${df} GROUP BY hook_name, date`).all() as Record<string, unknown>[];
    return c.json({ totalFires: daily.reduce((a, r) => a + ((r as { fires: number }).fires ?? 0), 0), daily }, 200);
  });

  app.openapi(getByProject, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = dayFilter(range, "started_at");
    const projects = db.prepare(`SELECT cwd, COUNT(*) AS session_count, SUM(effective_tokens) AS effective_tokens, SUM((SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = s.session_id)) AS tool_count FROM sessions s WHERE cwd IS NOT NULL AND ${df} GROUP BY cwd ORDER BY effective_tokens DESC LIMIT 20`).all() as { cwd: string; session_count: number; effective_tokens: number | null; tool_count: number | null }[];
    return c.json({ projects }, 200);
  });

  app.openapi(getAgentFanout, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = dayFilter(range, "ts");
    const sessions = db.prepare(`SELECT tc.session_id, s.title, COUNT(*) AS agent_calls FROM tool_calls tc JOIN sessions s ON s.session_id = tc.session_id WHERE tc.tool_name='Agent' AND ${df} GROUP BY tc.session_id ORDER BY agent_calls DESC LIMIT 20`).all() as { session_id: string; title: string | null; agent_calls: number }[];
    return c.json({ sessions }, 200);
  });

  app.openapi(getEditDecisions, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = dayFilter(range);
    const by_tool = db.prepare(`SELECT tool_name, decision, COUNT(*) AS count FROM otel_events WHERE event_name='tool_decision' AND tool_name IN ('Edit','MultiEdit','Write','NotebookEdit') AND ${df} GROUP BY tool_name, decision`).all() as Array<{ tool_name: string; decision: string; count: number }>;
    const total = by_tool.reduce((a, r) => a + r.count, 0);
    const accepted = by_tool.filter((r) => r.decision === "accept").reduce((a, r) => a + r.count, 0);
    return c.json({ total, accepted, accept_rate: total > 0 ? accepted / total : null, low_sample: total < 10, by_tool: by_tool as Record<string, unknown>[] }, 200);
  });

  app.openapi(getProductivity, (c) => {
    const range = parseRange(c.req.valid("query").range);
    const df = dayFilter(range);
    const metrics = ["claude_code.commit.count", "claude_code.pull_request.count", "claude_code.lines_of_code.count"];
    const totals: Record<string, number> = {};
    for (const m of metrics) {
      const row = db.prepare(`SELECT SUM(value) AS total FROM otel_metrics WHERE metric_name=? AND ${df}`).get(m) as { total: number | null };
      totals[m] = row.total ?? 0;
    }
    const daily = db.prepare(`SELECT DATE(timestamp,'localtime') AS date, metric_name, SUM(value) AS total FROM otel_metrics WHERE metric_name IN ('claude_code.commit.count','claude_code.pull_request.count','claude_code.lines_of_code.count') AND ${df} GROUP BY date, metric_name ORDER BY date`).all() as Record<string, unknown>[];
    return c.json({ totals, daily }, 200);
  });

  app.openapi(getPressure, (c) => {
    const maxRetries = parseInt(process.env.CLAUDE_CODE_MAX_RETRIES ?? "10", 10) || 10;
    const exhausted = (db.prepare(`SELECT COUNT(*) AS n FROM otel_events WHERE event_name='api_request' AND attempt_count >= ? AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`).get(maxRetries) as { n: number }).n;
    const compactions = (db.prepare(`SELECT COUNT(*) AS n FROM otel_events WHERE event_name='compaction' AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')`).get() as { n: number }).n;
    const recent_api_errors = db.prepare(`SELECT event_name, tool_name, error_message, status_code, attempt_count, timestamp FROM otel_events WHERE event_name='api_error' AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime') ORDER BY timestamp DESC LIMIT 10`).all() as Record<string, unknown>[];
    return c.json({ retry_exhaustion_count: exhausted, retry_threshold: maxRetries, compaction_count: compactions, recent_api_errors }, 200);
  });

  app.openapi(getAttention, (c) => {
    const issues: Array<{ type: string; message: string }> = [];
    const stale = db.prepare(`SELECT session_id, started_at FROM sessions WHERE ended_at IS NULL AND started_at < DATETIME('now','-15 minutes') LIMIT 5`).all() as Array<{ session_id: string; started_at: string }>;
    for (const s of stale) issues.push({ type: "stuck_session", message: `Session ${s.session_id.slice(0, 8)} running since ${s.started_at}` });
    const errorCount = (db.prepare(`SELECT COUNT(*) AS n FROM otel_events WHERE event_name='api_error' AND timestamp > DATETIME('now','-5 minutes')`).get() as { n: number }).n;
    if (errorCount >= 3) issues.push({ type: "api_errors", message: `${errorCount} API errors in the last 5 minutes` });
    return c.json({ issues, all_clear: issues.length === 0 }, 200);
  });

  return app;
}
