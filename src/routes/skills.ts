import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { syncSkills } from "../lib/sync_skills";
import { execWrite } from "../db";

export function skillsRouter(db: Database) {
  const app = new Hono();

  app.get("/", (c) => {
    const env = c.req.query("environment");
    const userInvocable = c.req.query("user_invocable");

    let where = "WHERE 1=1";
    const args: unknown[] = [];
    if (env) { where += " AND environment=?"; args.push(env); }
    if (userInvocable === "1") { where += " AND user_invocable=1"; }

    const skills = db.prepare(`
      SELECT name, environment, description, path, autonomy_level, user_invocable, script_count, last_modified
      FROM skills ${where}
      ORDER BY name
    `).all(...args);

    return c.json({ skills });
  });

  app.post("/sync", (c) => {
    const count = syncSkills(db);
    return c.json({ synced: count });
  });

  app.patch("/:name/autonomy", async (c) => {
    const name = c.req.param("name");
    let body: { autonomy_level: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid body" }, 400);
    }

    const valid = ["auto", "review", "manual"];
    if (!valid.includes(body.autonomy_level)) {
      return c.json({ error: "autonomy_level must be auto|review|manual" }, 400);
    }

    const existing = db.prepare("SELECT name FROM skills WHERE name=?").get(name);
    if (!existing) return c.json({ error: "not found" }, 404);

    execWrite(db, () => {
      db.prepare("UPDATE skills SET autonomy_level=? WHERE name=?")
        .run(body.autonomy_level, name);
    });

    return c.json({ updated: true });
  });

  return app;
}
