import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Database } from "bun:sqlite";
import { getLiveSessions, getLiveSessionState } from "../lib/live_sessions";
import { syncSessions } from "../lib/sync_sessions";
import { injectMessage } from "../lib/dispatcher";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sessionsRouter(db: Database) {
  const app = new Hono();

  // GET /api/sessions — paginated list
  app.get("/", (c) => {
    const page = parseInt(c.req.query("page") ?? "1", 10) || 1;
    const limit = Math.min(parseInt(c.req.query("limit") ?? "50", 10) || 50, 200);
    const offset = (page - 1) * limit;
    const range = c.req.query("range") ?? "30d";
    const source = c.req.query("source");
    const model = c.req.query("model");

    let where = "WHERE 1=1";
    const args: unknown[] = [];
    if (range === "today") { where += " AND DATE(started_at,'localtime')=DATE('now','localtime')"; }
    else if (range === "7d") { where += " AND DATE(started_at,'localtime')>=DATE('now','-6 days','localtime')"; }
    else if (range === "30d") { where += " AND DATE(started_at,'localtime')>=DATE('now','-29 days','localtime')"; }
    if (source) { where += " AND source=?"; args.push(source); }
    if (model) { where += " AND model=?"; args.push(model); }
    if (c.req.query("has_errors") === "true") { where += " AND error_count > 0"; }

    const total = (db.prepare(`SELECT COUNT(*) AS n FROM sessions ${where}`).get(...args) as { n: number }).n;
    const rows = db.prepare(`
      SELECT session_id, source, cwd, git_branch, model, started_at, ended_at,
             total_tokens, effective_tokens, cost_usd, error_count, stop_reason, title
      FROM sessions ${where}
      ORDER BY started_at DESC LIMIT ? OFFSET ?
    `).all(...args, limit, offset);

    return c.json({ total, page, limit, sessions: rows });
  });

  // GET /api/sessions/live
  app.get("/live", (c) => c.json({ sessions: getLiveSessions(db) }));

  // GET /api/sessions/live/:sid/state
  app.get("/live/:sid/state", (c) => {
    const sid = c.req.param("sid");
    if (!UUID_RE.test(sid)) return c.json({ error: "invalid session id" }, 400);
    const state = getLiveSessionState(db, sid);
    return state ? c.json(state) : c.json({ error: "not found" }, 404);
  });

  // GET /api/sessions/live/:sid/stream — SSE line-by-line feed
  app.get("/live/:sid/stream", (c) => {
    const sid = c.req.param("sid");
    if (!UUID_RE.test(sid)) return c.json({ error: "invalid session id" }, 400);

    return streamSSE(c, async (stream) => {
      // Poll live_session_state every 2s for 5 minutes, then close
      const deadline = Date.now() + 5 * 60 * 1000;
      let lastUpdatedAt: string | null = null;
      while (Date.now() < deadline) {
        const state = getLiveSessionState(db, sid);
        if (state && state.updated_at !== lastUpdatedAt) {
          lastUpdatedAt = state.updated_at;
          await stream.writeSSE({ data: JSON.stringify(state) });
        }
        await stream.sleep(2000);
      }
    });
  });

  // GET /api/sessions/outcomes — must be before /:id
  app.get("/outcomes", (c) => {
    const range = c.req.query("range") ?? "7d";
    const dayFilter =
      range === "today"
        ? "DATE(started_at,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(started_at,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(started_at,'localtime') >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT DATE(started_at,'localtime') AS date,
        SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) AS errored,
        SUM(CASE WHEN rate_limit_hit=1 AND error_count=0 THEN 1 ELSE 0 END) AS rate_limited,
        SUM(CASE WHEN stop_reason='max_tokens' AND rate_limit_hit=0 AND error_count=0 THEN 1 ELSE 0 END) AS truncated,
        SUM(CASE WHEN ended_at IS NULL AND rate_limit_hit=0 AND error_count=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS unfinished,
        SUM(CASE WHEN ended_at IS NOT NULL AND error_count=0 AND rate_limit_hit=0 AND (stop_reason IS NULL OR stop_reason!='max_tokens') THEN 1 ELSE 0 END) AS ok,
        COUNT(*) AS total
      FROM sessions WHERE ${dayFilter}
      GROUP BY date ORDER BY date
    `).all();
    return c.json({ daily: rows });
  });

  // GET /api/sessions/by-project — must be before /:id
  app.get("/by-project", (c) => {
    const range = c.req.query("range") ?? "7d";
    const dayFilter =
      range === "today"
        ? "DATE(started_at,'localtime') = DATE('now','localtime')"
        : range === "7d"
        ? "DATE(started_at,'localtime') >= DATE('now','-6 days','localtime')"
        : "DATE(started_at,'localtime') >= DATE('now','-29 days','localtime')";

    const rows = db.prepare(`
      SELECT cwd,
             COUNT(*) AS session_count,
             SUM(effective_tokens) AS effective_tokens
      FROM sessions
      WHERE cwd IS NOT NULL AND ${dayFilter}
      GROUP BY cwd ORDER BY effective_tokens DESC LIMIT 20
    `).all();
    return c.json({ projects: rows });
  });

  // GET /api/sessions/:id/details
  app.get("/:id", (c) => {
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ error: "invalid session id" }, 400);

    const session = db.prepare("SELECT * FROM sessions WHERE session_id=?").get(id);
    if (!session) return c.json({ error: "not found" }, 404);

    const tools = db.prepare(`
      SELECT tool_use_id, tool_name, ts, duration_ms, error
      FROM tool_calls WHERE session_id=? ORDER BY ts ASC
    `).all(id);

    return c.json({ session, tools });
  });

  // GET /api/summary — today's KPIs
  app.get("/summary", (c) => {
    const today = db.prepare(`
      SELECT COUNT(*) AS sessions,
             SUM(total_tokens) AS tokens,
             SUM(error_count) AS errors
      FROM sessions
      WHERE DATE(started_at,'localtime')=DATE('now','localtime')
    `).get() as { sessions: number; tokens: number | null; errors: number | null };

    const toolCount = (db.prepare(`
      SELECT COUNT(*) AS n FROM tool_calls
      WHERE DATE(ts,'localtime')=DATE('now','localtime')
    `).get() as { n: number }).n;

    return c.json({
      today_sessions: today.sessions ?? 0,
      today_tokens: today.tokens ?? 0,
      today_tools: toolCount,
      today_errors: today.errors ?? 0,
    });
  });

  // POST /api/sessions/live/:sid/message — inject text into running task
  app.post("/live/:sid/message", async (c) => {
    const sid = c.req.param("sid");
    if (!UUID_RE.test(sid)) return c.json({ error: "invalid session id" }, 400);

    const body = await c.req.json().catch(() => null) as { text?: string } | null;
    if (!body?.text) return c.json({ error: "text required" }, 400);

    // Find task running this session
    const task = db.prepare(
      `SELECT task_id FROM ops_tasks WHERE session_id=? AND status='running' LIMIT 1`
    ).get(sid) as { task_id: string } | undefined;

    if (!task) return c.json({ error: "no running task for this session" }, 404);

    const ok = injectMessage(db, task.task_id, body.text);
    return c.json({ ok });
  });

  // POST /api/sync — manual trigger
  app.post("/sync", async (c) => {
    // fire-and-forget; don't await so the HTTP response is immediate
    syncSessions(db).catch((e) => console.error("[sync] error:", e));
    return c.json({ started: true });
  });

  return app;
}
