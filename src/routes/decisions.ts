import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { execWrite } from "../db";
import { injectMessage } from "../lib/dispatcher";
import { z } from "zod";

const AnswerBody = z.object({ answer: z.string().min(1) });

export function decisionsRouter(db: Database) {
  const app = new Hono();

  app.get("/", (c) => {
    const status = c.req.query("status") ?? "pending";
    const rows = db.prepare(`
      SELECT d.*, s.title AS session_title
      FROM ops_decisions d
      LEFT JOIN sessions s ON s.session_id = d.session_id
      WHERE d.status = ?
      ORDER BY d.created_at DESC
      LIMIT 100
    `).all(status);
    return c.json({ decisions: rows });
  });

  app.post("/:id/answer", async (c) => {
    const id = c.req.param("id");
    const dec = db.prepare(`SELECT * FROM ops_decisions WHERE decision_id=?`).get(id) as { status: string; session_id: string; prompt: string } | undefined;
    if (!dec) return c.json({ error: "not found" }, 404);
    if (dec.status !== "pending") return c.json({ error: "already resolved" }, 400);

    const body = await c.req.json().catch(() => null);
    const parsed = AnswerBody.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { answer } = parsed.data;

    // Find running task by session_id
    const task = db.prepare(
      `SELECT task_id FROM ops_tasks WHERE session_id=? AND status='running' LIMIT 1`
    ).get(dec.session_id) as { task_id: string } | undefined;

    if (task) {
      injectMessage(db, task.task_id, answer);
    }

    execWrite(db, () => {
      db.prepare(`
        UPDATE ops_decisions SET status='answered', answer=?, answered_at=? WHERE decision_id=?
      `).run(answer, new Date().toISOString(), id);
    });

    return c.json({ ok: true, injected: !!task });
  });

  app.post("/:id/dismiss", (c) => {
    const id = c.req.param("id");
    const dec = db.prepare(`SELECT status FROM ops_decisions WHERE decision_id=?`).get(id) as { status: string } | undefined;
    if (!dec) return c.json({ error: "not found" }, 404);
    if (dec.status !== "pending") return c.json({ error: "already resolved" }, 400);

    execWrite(db, () => {
      db.prepare(`UPDATE ops_decisions SET status='dismissed', answered_at=? WHERE decision_id=?`)
        .run(new Date().toISOString(), id);
    });
    return c.json({ ok: true });
  });

  return app;
}
