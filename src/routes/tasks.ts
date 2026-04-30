import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { execWrite } from "../db";
import { enqueue, emergencyStop } from "../lib/dispatcher";
import { randomUUID } from "crypto";
import { z } from "zod";

const CreateTask = z.object({
  title: z.string().min(1),
  prompt: z.string().min(1),
  cwd: z.string().optional(),
  model: z.string().optional(),
});

export function tasksRouter(db: Database) {
  const app = new Hono();

  // GET /api/tasks
  app.get("/", (c) => {
    const status = c.req.query("status");
    const limit = Math.min(parseInt(c.req.query("limit") ?? "50", 10), 200);
    const offset = parseInt(c.req.query("offset") ?? "0", 10);

    let where = "WHERE 1=1";
    const args: unknown[] = [];
    if (status) { where += " AND status=?"; args.push(status); }

    const total = (db.prepare(`SELECT COUNT(*) AS n FROM ops_tasks ${where}`).get(...args) as { n: number }).n;
    const tasks = db.prepare(`
      SELECT * FROM ops_tasks ${where}
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(...args, limit, offset);

    return c.json({ total, tasks });
  });

  // POST /api/tasks
  app.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = CreateTask.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { title, prompt, cwd, model } = parsed.data;
    const taskId = randomUUID();
    const now = new Date().toISOString();

    execWrite(db, () => {
      db.prepare(`
        INSERT INTO ops_tasks (task_id, title, prompt, cwd, model, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'pending', ?)
      `).run(taskId, title, prompt, cwd ?? null, model ?? null, now);
    });

    enqueue(db, taskId);

    const task = db.prepare(`SELECT * FROM ops_tasks WHERE task_id=?`).get(taskId);
    return c.json(task, 201);
  });

  // GET /api/tasks/:id
  app.get("/:id", (c) => {
    const task = db.prepare(`SELECT * FROM ops_tasks WHERE task_id=?`).get(c.req.param("id"));
    if (!task) return c.json({ error: "not found" }, 404);

    // Include tool timeline from sessions if session_id is set
    const t = task as { session_id?: string };
    const tools = t.session_id
      ? db.prepare(`
          SELECT tool_use_id, tool_name, ts, duration_ms, error
          FROM tool_calls WHERE session_id=? ORDER BY ts DESC LIMIT 50
        `).all(t.session_id)
      : [];

    return c.json({ task, tools });
  });

  // PATCH /api/tasks/:id/cancel
  app.patch("/:id/cancel", (c) => {
    const id = c.req.param("id");
    const task = db.prepare(`SELECT status FROM ops_tasks WHERE task_id=?`).get(id) as { status: string } | undefined;
    if (!task) return c.json({ error: "not found" }, 404);
    if (!["pending", "running"].includes(task.status)) {
      return c.json({ error: `cannot cancel task in status '${task.status}'` }, 400);
    }

    if (task.status === "running") {
      emergencyStop(db, id);
    } else {
      execWrite(db, () => {
        db.prepare(`UPDATE ops_tasks SET status='cancelled', ended_at=? WHERE task_id=?`)
          .run(new Date().toISOString(), id);
      });
    }

    return c.json({ ok: true });
  });

  // DELETE /api/tasks/:id
  app.delete("/:id", (c) => {
    const id = c.req.param("id");
    const task = db.prepare(`SELECT status FROM ops_tasks WHERE task_id=?`).get(id) as { status: string } | undefined;
    if (!task) return c.json({ error: "not found" }, 404);
    if (["pending", "running"].includes(task.status)) {
      return c.json({ error: "cancel task before deleting" }, 400);
    }

    execWrite(db, () => {
      db.prepare(`DELETE FROM ops_tasks WHERE task_id=?`).run(id);
    });
    return c.json({ ok: true });
  });

  return app;
}
