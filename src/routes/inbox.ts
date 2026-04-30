import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { execWrite } from "../db";

export function inboxRouter(db: Database) {
  const app = new Hono();

  app.get("/", (c) => {
    const unreadOnly = c.req.query("unread") === "true";
    const rows = db.prepare(`
      SELECT i.*, s.title AS session_title
      FROM ops_inbox i
      LEFT JOIN sessions s ON s.session_id = i.session_id
      ${unreadOnly ? "WHERE i.read = 0" : ""}
      ORDER BY i.read ASC, i.created_at DESC
      LIMIT 100
    `).all();
    const unreadCount = (db.prepare(`SELECT COUNT(*) AS n FROM ops_inbox WHERE read=0`).get() as { n: number }).n;
    return c.json({ messages: rows, unread_count: unreadCount });
  });

  app.post("/:id/read", (c) => {
    const id = c.req.param("id");
    if (!db.prepare(`SELECT 1 FROM ops_inbox WHERE message_id=?`).get(id)) {
      return c.json({ error: "not found" }, 404);
    }
    execWrite(db, () => {
      db.prepare(`UPDATE ops_inbox SET read=1 WHERE message_id=?`).run(id);
    });
    return c.json({ ok: true });
  });

  app.delete("/:id", (c) => {
    const id = c.req.param("id");
    if (!db.prepare(`SELECT 1 FROM ops_inbox WHERE message_id=?`).get(id)) {
      return c.json({ error: "not found" }, 404);
    }
    execWrite(db, () => {
      db.prepare(`DELETE FROM ops_inbox WHERE message_id=?`).run(id);
    });
    return c.json({ ok: true });
  });

  return app;
}
