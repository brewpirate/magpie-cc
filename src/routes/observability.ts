import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { parseRange } from "../lib/daybucket";

export function observabilityRouter(db: Database) {
  const app = new Hono();

  // GET /api/usage/tokens — daily breakdown
  app.get("/usage/tokens", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "date = DATE('now','localtime')"
        : range === "7d"
        ? "date >= DATE('now','-6 days','localtime')"
        : "date >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT date, model, source,
             SUM(input_tokens) AS input_tokens,
             SUM(output_tokens) AS output_tokens,
             SUM(cache_read_tokens) AS cache_read_tokens,
             SUM(cache_create_tokens) AS cache_create_tokens
      FROM token_usage
      WHERE ${dayFilter}
      GROUP BY date, model, source
      ORDER BY date DESC, model
    `).all();

    const totals = db.prepare(`
      SELECT SUM(input_tokens) AS input_tokens,
             SUM(output_tokens) AS output_tokens,
             SUM(cache_read_tokens) AS cache_read_tokens,
             SUM(cache_create_tokens) AS cache_create_tokens
      FROM token_usage WHERE ${dayFilter}
    `).get() as Record<string, number | null>;

    return c.json({ totals, daily: rows });
  });

  // GET /api/usage/cache — cache efficiency
  app.get("/usage/cache", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "date = DATE('now','localtime')"
        : range === "7d"
        ? "date >= DATE('now','-6 days','localtime')"
        : "date >= DATE('now','-29 days','localtime')";

    const totals = db.prepare(`
      SELECT SUM(input_tokens) AS input,
             SUM(output_tokens) AS output,
             SUM(cache_read_tokens) AS cache_read,
             SUM(cache_create_tokens) AS cache_create
      FROM token_usage WHERE ${dayFilter}
    `).get() as { input: number; output: number; cache_read: number; cache_create: number };

    const billable = (totals.input ?? 0) + (totals.cache_read ?? 0) + (totals.cache_create ?? 0);
    const hitRate = billable > 0 ? (totals.cache_read ?? 0) / billable : 0;
    const lowSample = billable < 10_000;

    const daily = db.prepare(`
      SELECT date,
             SUM(input_tokens) AS input,
             SUM(cache_read_tokens) AS cache_read,
             SUM(cache_create_tokens) AS cache_create
      FROM token_usage WHERE ${dayFilter}
      GROUP BY date ORDER BY date
    `).all() as Array<{ date: string; input: number; cache_read: number; cache_create: number }>;

    const dailyHitRates = daily.map((d) => {
      const b = (d.input ?? 0) + (d.cache_read ?? 0) + (d.cache_create ?? 0);
      return { date: d.date, hit_rate: b > 0 ? (d.cache_read ?? 0) / b : 0, billable_tokens: b };
    });

    return c.json({ hit_rate: hitRate, low_sample: lowSample, billable_tokens: billable, daily: dailyHitRates });
  });

  // GET /api/sessions/outcomes
  app.get("/sessions/outcomes", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(started_at,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(started_at,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(started_at,'localtime') >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
        SUM(CASE WHEN rate_limit_hit = 1 AND error_count = 0 THEN 1 ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
        SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND stop_reason!='max_tokens' THEN 1 ELSE 0 END) AS unfinished,
        SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND stop_reason!='max_tokens' THEN 1 ELSE 0 END) AS ok,
        COUNT(*) AS total
      FROM sessions
      WHERE ${dayFilter}
      GROUP BY date ORDER BY date
    `).all();

    return c.json({ daily: rows });
  });

  // GET /api/tools/latency
  app.get("/tools/latency", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(ts,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(ts,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(ts,'localtime') >= DATE('now','-29 days','localtime')";

    // SQLite doesn't have built-in percentile; approximate p95 by sorting
    const tools = db.prepare(`
      SELECT tool_name,
             COUNT(*) AS call_count,
             AVG(duration_ms) AS avg_ms,
             MAX(duration_ms) AS max_ms,
             SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS error_count
      FROM tool_calls
      WHERE duration_ms IS NOT NULL AND ${dayFilter}
      GROUP BY tool_name
      ORDER BY avg_ms DESC
    `).all() as Array<{
      tool_name: string;
      call_count: number;
      avg_ms: number;
      max_ms: number;
      error_count: number;
    }>;

    // For each tool, compute p95 via ordered sample
    const result = tools.map((t) => {
      const durations = db.prepare(`
        SELECT duration_ms FROM tool_calls
        WHERE tool_name=? AND duration_ms IS NOT NULL AND ${dayFilter}
        ORDER BY duration_ms
      `).all(t.tool_name).map((r) => (r as { duration_ms: number }).duration_ms);
      const p95Idx = Math.floor(durations.length * 0.95);
      const p50Idx = Math.floor(durations.length * 0.5);
      return {
        tool_name: t.tool_name,
        call_count: t.call_count,
        p50_ms: durations[p50Idx] ?? null,
        p95_ms: durations[Math.min(p95Idx, durations.length - 1)] ?? null,
        max_ms: t.max_ms,
        error_rate: t.call_count > 0 ? t.error_count / t.call_count : 0,
      };
    });

    return c.json({ tools: result.sort((a, b) => (b.p95_ms ?? 0) - (a.p95_ms ?? 0)) });
  });

  // GET /api/hooks/activity
  app.get("/hooks/activity", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(timestamp,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(timestamp,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(timestamp,'localtime') >= DATE('now','-29 days','localtime')";

    const starts = db.prepare(`
      SELECT tool_name AS hook_name,
             DATE(timestamp,'localtime') AS date,
             COUNT(*) AS fires,
             session_id,
             timestamp
      FROM otel_events
      WHERE event_name = 'hook_execution_start' AND ${dayFilter}
      GROUP BY hook_name, date
    `).all() as Array<{ hook_name: string; date: string; fires: number }>;

    const totalFires = starts.reduce((a, r) => a + r.fires, 0);

    return c.json({ totalFires, daily: starts });
  });

  // GET /api/sessions/by-project
  app.get("/sessions/by-project", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(started_at,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(started_at,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(started_at,'localtime') >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT cwd,
             COUNT(*) AS session_count,
             SUM(effective_tokens) AS effective_tokens,
             SUM((SELECT COUNT(*) FROM tool_calls tc WHERE tc.session_id = s.session_id)) AS tool_count
      FROM sessions s
      WHERE cwd IS NOT NULL AND ${dayFilter}
      GROUP BY cwd
      ORDER BY effective_tokens DESC
      LIMIT 20
    `).all();

    return c.json({ projects: rows });
  });

  // GET /api/tools/agent-fanout
  app.get("/tools/agent-fanout", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(ts,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(ts,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(ts,'localtime') >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT tc.session_id,
             s.title,
             COUNT(*) AS agent_calls
      FROM tool_calls tc
      JOIN sessions s ON s.session_id = tc.session_id
      WHERE tc.tool_name = 'Agent' AND ${dayFilter}
      GROUP BY tc.session_id
      ORDER BY agent_calls DESC
      LIMIT 20
    `).all();

    return c.json({ sessions: rows });
  });

  // GET /api/tools/edit-decisions
  app.get("/tools/edit-decisions", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(timestamp,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(timestamp,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(timestamp,'localtime') >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT tool_name,
             decision,
             COUNT(*) AS count
      FROM otel_events
      WHERE event_name = 'tool_decision'
        AND tool_name IN ('Edit','MultiEdit','Write','NotebookEdit')
        AND ${dayFilter}
      GROUP BY tool_name, decision
    `).all() as Array<{ tool_name: string; decision: string; count: number }>;

    const total = rows.reduce((a, r) => a + r.count, 0);
    const accepted = rows.filter((r) => r.decision === "accept").reduce((a, r) => a + r.count, 0);

    return c.json({
      total,
      accepted,
      accept_rate: total > 0 ? accepted / total : null,
      low_sample: total < 10,
      by_tool: rows,
    });
  });

  // GET /api/activity/productivity
  app.get("/activity/productivity", (c) => {
    const range = parseRange(c.req.query("range"));
    const dayFilter =
      range === "today"
        ? "DATE(timestamp,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(timestamp,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(timestamp,'localtime') >= DATE('now','-29 days','localtime')";

    const metrics = ["claude_code.commit.count", "claude_code.pull_request.count", "claude_code.lines_of_code.count"];
    const result: Record<string, number> = {};

    for (const m of metrics) {
      const row = db.prepare(`
        SELECT SUM(value) AS total FROM otel_metrics
        WHERE metric_name = ? AND ${dayFilter}
      `).get(m) as { total: number | null };
      result[m] = row.total ?? 0;
    }

    const daily = db.prepare(`
      SELECT DATE(timestamp,'localtime') AS date, metric_name, SUM(value) AS total
      FROM otel_metrics
      WHERE metric_name IN ('claude_code.commit.count','claude_code.pull_request.count','claude_code.lines_of_code.count')
        AND ${dayFilter}
      GROUP BY date, metric_name
      ORDER BY date
    `).all();

    return c.json({ totals: result, daily });
  });

  // GET /api/system/pressure
  app.get("/system/pressure", (c) => {
    const maxRetries = (() => {
      try {
        return parseInt(process.env.CLAUDE_CODE_MAX_RETRIES ?? "10", 10);
      } catch {
        return 10;
      }
    })();

    const exhausted = (db.prepare(`
      SELECT COUNT(*) AS n FROM otel_events
      WHERE event_name = 'api_request' AND attempt_count >= ?
        AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')
    `).get(maxRetries) as { n: number }).n;

    const compactions = (db.prepare(`
      SELECT COUNT(*) AS n FROM otel_events
      WHERE event_name = 'compaction'
        AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')
    `).get() as { n: number }).n;

    const recentErrors = db.prepare(`
      SELECT event_name, tool_name, error_message, status_code, attempt_count, timestamp
      FROM otel_events
      WHERE event_name = 'api_error'
        AND DATE(timestamp,'localtime') >= DATE('now','-7 days','localtime')
      ORDER BY timestamp DESC LIMIT 10
    `).all();

    return c.json({
      retry_exhaustion_count: exhausted,
      retry_threshold: maxRetries,
      compaction_count: compactions,
      recent_api_errors: recentErrors,
    });
  });

  // GET /api/attention
  app.get("/attention", (c) => {
    const issues: Array<{ type: string; message: string }> = [];

    // Stuck tool calls (open tool_use with no matching tool_result for > 10min)
    // We detect this via sessions with ended_at IS NULL that haven't been seen recently
    const staleSessions = db.prepare(`
      SELECT session_id, started_at FROM sessions
      WHERE ended_at IS NULL
        AND started_at < DATETIME('now', '-15 minutes')
      LIMIT 5
    `).all() as Array<{ session_id: string; started_at: string }>;

    for (const s of staleSessions) {
      issues.push({ type: "stuck_session", message: `Session ${s.session_id.slice(0, 8)} has been running since ${s.started_at}` });
    }

    // Recent api_error bursts
    const errorCount = (db.prepare(`
      SELECT COUNT(*) AS n FROM otel_events
      WHERE event_name = 'api_error'
        AND timestamp > DATETIME('now', '-5 minutes')
    `).get() as { n: number }).n;

    if (errorCount >= 3) {
      issues.push({ type: "api_errors", message: `${errorCount} API errors in the last 5 minutes` });
    }

    return c.json({ issues, all_clear: issues.length === 0 });
  });

  return app;
}
