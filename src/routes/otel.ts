import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { insertLogBatch, insertMetricBatch } from "../lib/otlp";

export function otelRouter(db: Database) {
  const app = new Hono();

  // Always 200 — Claude Code doesn't retry on success responses.
  // Per-row errors are silently counted in otelDropsTotal.
  app.post("/logs", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ dropped: true }, 200);
    }
    insertLogBatch(db, body);
    return c.json({ ok: true }, 200);
  });

  app.post("/metrics", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ dropped: true }, 200);
    }
    insertMetricBatch(db, body);
    return c.json({ ok: true }, 200);
  });

  return app;
}
