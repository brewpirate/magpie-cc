import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { execWrite } from "../db";
import { parseCron, nextFireAt } from "../lib/scheduler";
import { randomUUID } from "crypto";
import { z } from "zod";

const CreateSchedule = z.object({
  title: z.string().min(1),
  cron: z.string().min(1),
  prompt: z.string().min(1),
  cwd: z.string().optional(),
  model: z.string().optional(),
});

const PatchSchedule = z.object({
  title: z.string().min(1).optional(),
  cron: z.string().min(1).optional(),
  prompt: z.string().min(1).optional(),
  cwd: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
});

export function schedulesRouter(db: Database) {
  const app = new Hono();

  app.get("/", (c) => {
    const rows = db.prepare(`SELECT * FROM ops_schedules ORDER BY created_at DESC`).all();
    return c.json({ schedules: rows });
  });

  app.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = CreateSchedule.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { title, cron, prompt, cwd, model } = parsed.data;
    if (!parseCron(cron)) return c.json({ error: "invalid cron — use: M H * * DOW" }, 400);

    const scheduleId = randomUUID();
    const now = new Date().toISOString();
    const next = nextFireAt(cron)?.toISOString() ?? null;

    execWrite(db, () => {
      db.prepare(`
        INSERT INTO ops_schedules (schedule_id, title, cron, prompt, cwd, model, enabled, next_fire_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(scheduleId, title, cron, prompt, cwd ?? null, model ?? null, next, now);
    });

    return c.json(db.prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`).get(scheduleId), 201);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = db.prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`).get(id);
    if (!existing) return c.json({ error: "not found" }, 404);

    const body = await c.req.json().catch(() => null);
    const parsed = PatchSchedule.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { title, cron, prompt, cwd, model, enabled } = parsed.data;
    if (cron && !parseCron(cron)) return c.json({ error: "invalid cron — use: M H * * DOW" }, 400);

    const ex = existing as Record<string, unknown>;
    const newCron = cron ?? ex.cron as string;
    const next = nextFireAt(newCron)?.toISOString() ?? null;

    execWrite(db, () => {
      db.prepare(`
        UPDATE ops_schedules SET
          title = ?, cron = ?, prompt = ?, cwd = ?, model = ?,
          enabled = ?, next_fire_at = ?
        WHERE schedule_id = ?
      `).run(
        title ?? ex.title,
        newCron,
        prompt ?? ex.prompt,
        cwd !== undefined ? cwd : ex.cwd,
        model !== undefined ? model : ex.model,
        enabled !== undefined ? (enabled ? 1 : 0) : ex.enabled,
        next,
        id,
      );
    });

    return c.json(db.prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`).get(id));
  });

  app.delete("/:id", (c) => {
    const id = c.req.param("id");
    if (!db.prepare(`SELECT 1 FROM ops_schedules WHERE schedule_id=?`).get(id)) {
      return c.json({ error: "not found" }, 404);
    }
    execWrite(db, () => {
      // Cancel any pending tasks spawned by this schedule
      db.prepare(
        `UPDATE ops_tasks SET status='cancelled', ended_at=? WHERE schedule_id=? AND status='pending'`
      ).run(new Date().toISOString(), id);
      db.prepare(`DELETE FROM ops_schedules WHERE schedule_id=?`).run(id);
    });
    return c.json({ ok: true });
  });

  return app;
}
