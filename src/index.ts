import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { apiReference } from "@scalar/hono-api-reference";

import { getDb } from "./db";
import { healthRouter } from "./routes/health";
import { otelRouter } from "./routes/otel";
import { sessionsRouter } from "./routes/sessions";
import { observabilityRouter } from "./routes/observability";
import { mcpRouter } from "./routes/mcp";
import { skillsRouter } from "./routes/skills";
import { firehoseRouter } from "./routes/firehose";
import { syncSessions } from "./lib/sync_sessions";
import { syncSkills } from "./lib/sync_skills";
import { runRetention } from "./lib/retention";

const PORT = parseInt(process.env.PORT ?? "8765", 10);
const HOST = process.env.HOST ?? "127.0.0.1";
const SYNC_INTERVAL = parseInt(process.env.CC_SYNC_INTERVAL ?? "120", 10) * 1000;

const db = getDb();
const app = new Hono();

app.use("*", cors({ origin: "*" }));

// ---- OTEL ingest (outside /api — Claude Code posts to /v1/*) ----
const v1 = otelRouter(db);
app.route("/v1", v1);

// ---- API routes ----
const api = new Hono();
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
// MCP + Skills + Firehose
api.route("/mcp", mcpRouter(db));
api.route("/skills", skillsRouter(db));
api.route("/firehose", firehoseRouter(db));

// Phase 2 stubs — tell clients what's coming
const phase2Routes = [
  "/tasks", "/schedules", "/decisions", "/inbox", "/dispatcher",
  "/system/emergency-stop", "/system/emergency-resume",
];
for (const route of phase2Routes) {
  api.all(`${route}`, (c) => c.json({ error: "Phase 2 — not yet implemented", phase: 2 }, 404));
  api.all(`${route}/*`, (c) => c.json({ error: "Phase 2 — not yet implemented", phase: 2 }, 404));
}

app.route("/api", api);

// ---- OpenAPI docs ----
app.get("/api/openapi.json", (c) =>
  c.json({
    openapi: "3.1.0",
    info: { title: "Command Centre API", version: "0.1.0" },
    paths: {},
    note: "Full OpenAPI spec generation planned for Phase 4",
  })
);
app.get(
  "/api/docs",
  apiReference({ spec: { url: "/api/openapi.json" }, pageTitle: "Command Centre" })
);

// ---- Serve UI ----
const uiDistPath = new URL("../ui/dist", import.meta.url).pathname;
app.use("/*", serveStatic({ root: uiDistPath }));
app.get("/*", serveStatic({ path: `${uiDistPath}/index.html` }));

// ---- Background loops ----
let syncRunning = false;
setInterval(async () => {
  if (syncRunning) return;
  syncRunning = true;
  try {
    await syncSessions(db);
    db.prepare(
      "INSERT INTO activities (event_type, detail, created_at) VALUES ('sync_loop_heartbeat','',?)"
    ).run(new Date().toISOString());
  } catch (e) {
    console.error("[sync loop]", e);
  } finally {
    syncRunning = false;
  }
}, SYNC_INTERVAL);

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

console.log(`Command Centre listening on http://${HOST}:${PORT}`);

export default {
  port: PORT,
  hostname: HOST,
  fetch: app.fetch,
};
