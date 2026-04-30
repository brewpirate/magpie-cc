import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { otelDropsTotal } from "../lib/otlp";

const SERVER_STARTED = Date.now();

export function healthRouter(db: Database) {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true, ts: new Date().toISOString() }));

  app.get("/system/health", (c) => {
    const uptimeMs = Date.now() - SERVER_STARTED;

    const lastOtel = db
      .prepare("SELECT MAX(received_at) AS ts FROM otel_events")
      .get() as { ts: string | null };

    const lastSync = db
      .prepare("SELECT MAX(created_at) AS ts FROM activities WHERE event_type = 'sync_loop_heartbeat'")
      .get() as { ts: string | null };

    const memUsage = process.memoryUsage();

    return c.json({
      ok: true,
      uptime_ms: uptimeMs,
      memory_rss_mb: Math.round(memUsage.rss / 1024 / 1024),
      otel_last_event_at: lastOtel.ts,
      sync_last_at: lastSync.ts,
      otel_drops_total: otelDropsTotal,
      tzname: Intl.DateTimeFormat().resolvedOptions().timeZone,
      telegram_enabled: !!(process.env.TELEGRAM_BOT_TOKEN &&
        db.prepare(`SELECT 1 FROM telegram_state WHERE key='chat_id'`).get()),
      telegram_last_seen: (db.prepare(`SELECT value FROM telegram_state WHERE key='last_seen'`).get() as { value: string } | null)?.value ?? null,
    });
  });

  app.get("/system/state", (c) => {
    const rows = db
      .prepare("SELECT key, value FROM system_state")
      .all() as Array<{ key: string; value: string }>;
    const state: Record<string, string> = {};
    for (const r of rows) state[r.key] = r.value;
    return c.json(state);
  });

  return app;
}
