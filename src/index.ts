import { OpenAPIHono } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { apiReference } from "@scalar/hono-api-reference";

import { getDb } from "./db";
import { healthRouter } from "./routes/health";
import { otelRouter } from "./routes/otel";
import { sessionsRouter } from "./routes/sessions";
import { observabilityRouter } from "./routes/observability";
import { tokensRouter } from "./routes/tokens";
import { mcpRouter } from "./routes/mcp";
import { skillsRouter } from "./routes/skills";
import { firehoseRouter } from "./routes/firehose";
import { syncSessions } from "./lib/sync_sessions";
import { syncSubagents } from "./lib/sync_subagents";
import { syncSkills } from "./lib/sync_skills";
import { runRetention } from "./lib/retention";
import { materializeSchedules } from "./lib/scheduler";
import { emergencyStopAll, runningCount, queueDepth, enqueue } from "./lib/dispatcher";
import { tasksRouter } from "./routes/tasks";
import { schedulesRouter } from "./routes/schedules";
import { decisionsRouter } from "./routes/decisions";
import { inboxRouter } from "./routes/inbox";
import { telegramRouter } from "./routes/telegram";
import { diaryRouter } from "./routes/diary";
import { ccSettingsRouter } from "./routes/cc_settings";
import { accountsRouter } from "./routes/accounts";
import { runNotifier } from "./lib/notifier";
import { startLongPoll } from "./lib/telegram_handler";
import { terminalWs } from "./lib/terminal_ws";
import {
  getTotpSecret,
  verifyTotpCode,
  setTotpSecret,
  clearTotpSecret,
  generateTotpSecret,
  buildAuthUri,
} from "./lib/totp";

const PORT = parseInt(process.env.PORT ?? "8765", 10);
const HOST = process.env.HOST ?? "127.0.0.1";
const SYNC_INTERVAL = parseInt(process.env.CC_SYNC_INTERVAL ?? "120", 10) * 1000;

const db = getDb();
const app = new OpenAPIHono();

app.use("*", cors({ origin: "*" }));

// ---- OTEL ingest (outside /api — Claude Code posts to /v1/*) ----
const v1 = otelRouter(db);
app.route("/v1", v1);

// ---- API routes ----
const api = new OpenAPIHono();
// Health (/, /system/health, /system/state)
api.route("/", healthRouter(db));
// Sessions (/sessions/*, summary, sync)
api.route("/sessions", sessionsRouter(db));
// Top-level endpoints that sessionsRouter exposes at sub-paths need re-mounting
// /api/summary lives in sessionsRouter as GET /summary — access via /api/sessions/summary
// but spec wants /api/summary, so we re-expose it here:
api.get("/summary", (c) => {
  const today = db.prepare(`
    SELECT COUNT(*) AS sessions, SUM(total_tokens) AS tokens, SUM(error_count) AS errors
    FROM sessions WHERE DATE(started_at,'localtime')=DATE('now','localtime')
  `).get() as { sessions: number; tokens: number | null; errors: number | null };
  const toolCount = (db.prepare(`
    SELECT COUNT(*) AS n FROM tool_calls WHERE DATE(ts,'localtime')=DATE('now','localtime')
  `).get() as { n: number }).n;
  return c.json({ today_sessions: today.sessions ?? 0, today_tokens: today.tokens ?? 0, today_tools: toolCount, today_errors: today.errors ?? 0 });
});
api.post("/sync", (c) => {
  syncSessions(db).catch((e) => console.error("[sync]", e));
  return c.json({ started: true });
});
// Observability — mount at /api root since paths already include full prefix
const obs = observabilityRouter(db);
api.route("/", obs);
// Tokens (/api/tokens/*) — paths already include full prefix
api.route("/", tokensRouter(db));
// MCP + Skills + Firehose
api.route("/mcp", mcpRouter(db));
api.route("/skills", skillsRouter(db));
api.route("/firehose", firehoseRouter(db));

// Phase 2 routes
api.route("/tasks", tasksRouter(db));
api.route("/schedules", schedulesRouter(db));
api.route("/decisions", decisionsRouter(db));
api.route("/inbox", inboxRouter(db));
api.route("/telegram", telegramRouter(db));
api.route("/diary", diaryRouter(db));
api.route("/cc-settings", ccSettingsRouter());
api.route("/accounts", accountsRouter());

// Dispatcher trigger
api.post("/dispatcher/trigger", async (c) => {
  const body = await c.req.json().catch(() => ({})) as { task_id?: string };
  if (!body.task_id) return c.json({ error: "task_id required" }, 400);
  const task = db.prepare(`SELECT status FROM ops_tasks WHERE task_id=?`).get(body.task_id) as { status: string } | undefined;
  if (!task) return c.json({ error: "not found" }, 404);
  if (task.status !== "pending") return c.json({ error: `task is '${task.status}', not pending` }, 400);
  enqueue(db, body.task_id);
  return c.json({ triggered: true });
});

// Terminal access (TOTP) — drawer surfaces these
api.get("/terminal/config", (c) => {
  return c.json({ auth: getTotpSecret(db) ? "totp" : "none" });
});
api.get("/terminal/totp/status", (c) => {
  return c.json({ configured: !!getTotpSecret(db) });
});
api.post("/terminal/totp/setup", (c) => {
  // Generates a fresh secret WITHOUT persisting. Caller verifies a code first
  // via /terminal/totp/confirm to prove the authenticator was successfully seeded.
  const secret = generateTotpSecret();
  return c.json({ secret, uri: buildAuthUri(secret) });
});
api.post("/terminal/totp/confirm", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { secret?: string; code?: string } | null;
  if (!body?.secret || !body?.code) return c.json({ error: "secret and code required" }, 400);
  if (!verifyTotpCode(body.secret, body.code)) return c.json({ error: "code didn't verify" }, 400);
  setTotpSecret(db, body.secret);
  return c.json({ ok: true as const });
});
api.post("/terminal/totp/disable", (c) => {
  clearTotpSecret(db);
  return c.json({ ok: true as const });
});

// Emergency stop
api.post("/system/emergency-stop", async (c) => {
  const body = await c.req.json().catch(() => ({})) as { task_id?: string };
  if (body.task_id) {
    const { emergencyStop } = await import("./lib/dispatcher");
    emergencyStop(db, body.task_id);
    return c.json({ ok: true, stopped: [body.task_id] });
  }
  emergencyStopAll(db);
  return c.json({ ok: true, stopped: "all" });
});
api.get("/system/emergency-stop/status", (c) => {
  return c.json({ running: runningCount(), queued: queueDepth() });
});

app.route("/api", api);

// Telegram webhook lives outside /api/ — Telegram posts here directly
app.route("/telegram", telegramRouter(db));

// ---- OpenAPI spec + Scalar UI ----
app.doc("/api/openapi.json", {
  openapi: "3.1.0",
  info: { title: "Command Centre API", version: "0.1.0", description: "Local Claude Code observability + mission control dashboard" },
  servers: [{ url: `http://${HOST}:${PORT}` }],
});
app.get(
  "/api/docs",
  apiReference({ spec: { url: "/api/openapi.json" }, pageTitle: "Command Centre" })
);

// ---- Serve UI ----
const uiDistPath = new URL("../ui/dist", import.meta.url).pathname;
app.use("/*", serveStatic({ root: uiDistPath }));
// SPA fallback: any unmatched non-API route returns index.html so client-side router can handle it
app.notFound(async (c) => {
  const html = await Bun.file(`${uiDistPath}/index.html`).text();
  return c.html(html);
});

// ---- Background loops ----
let syncRunning = false;
setInterval(async () => {
  if (syncRunning) return;
  syncRunning = true;
  try {
    await syncSessions(db);
    // Subagent sync runs after main sync so tool_calls is populated for the
    // parent_tool_use_id correlation.
    syncSubagents(db);
    db.prepare(
      "INSERT INTO activities (event_type, detail, created_at) VALUES ('sync_loop_heartbeat','',?)"
    ).run(new Date().toISOString());
  } catch (e) {
    console.error("[sync loop]", e);
  } finally {
    syncRunning = false;
  }
}, SYNC_INTERVAL);

// Schedule materializer — runs every 60s
setInterval(() => {
  try { materializeSchedules(db); } catch (e) { console.error("[scheduler]", e); }
}, 60_000);

// Telegram notifier — runs every 10s
setInterval(() => {
  runNotifier(db).catch(e => console.error("[notifier]", e));
}, 10_000);

// Start long-poll if no webhook configured (no-op if webhook is set or Telegram not configured)
startLongPoll(db).catch(e => console.error("[telegram]", e));

// Nightly retention check (every 4h, only deletes if CC_RETENTION_*_DAYS > 0)
setInterval(() => {
  try {
    const result = runRetention(db);
    if (result.otelDeleted + result.toolCallsDeleted > 0) {
      console.log(`[retention] deleted ${result.otelDeleted} otel rows, ${result.toolCallsDeleted} tool_call rows`);
    }
  } catch (e) {
    console.error("[retention]", e);
  }
}, 4 * 60 * 60 * 1000);

// Initial sync on startup
syncSessions(db)
  .then(() => syncSkills(db))
  .catch((e) => console.error("[startup sync]", e));

Bun.serve<{ sid: string }, never>({
  port: PORT,
  hostname: HOST,
  fetch(req, server) {
    const url = new URL(req.url);
    if (url.pathname === "/ws/terminal") {
      // TOTP gate (only when a secret is configured via setup_totp.ts)
      const secret = getTotpSecret(db);
      if (secret) {
        const code = url.searchParams.get("totp");
        if (!code || !verifyTotpCode(secret, code)) {
          return new Response("totp required", { status: 401 });
        }
      }
      const sid = url.searchParams.get("sid") ?? crypto.randomUUID();
      if (server.upgrade(req, { data: { sid } })) return; // WebSocket handed off
      return new Response("expected websocket upgrade", { status: 426 });
    }
    return app.fetch(req, server);
  },
  websocket: {
    open(ws) { terminalWs.open(ws); },
    message(ws, msg) { terminalWs.message(ws, msg); },
    close(ws) { terminalWs.close(ws); },
  },
});

console.log(`Command Centre listening on http://${HOST}:${PORT}`);
