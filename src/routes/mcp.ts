import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { getMcpServers, getMcpToolStats } from "../lib/mcp_analyzer";
import { execWrite } from "../db";

export function mcpRouter(db: Database) {
  const app = new Hono();

  app.get("/", (c) => {
    const range = c.req.query("range") ?? "7d";
    const servers = getMcpServers(db, range);
    return c.json({ servers });
  });

  app.get("/:server/tools", (c) => {
    const server = c.req.param("server");
    const range = c.req.query("range") ?? "7d";
    const tools = getMcpToolStats(db, server, range);
    return c.json({ server, tools });
  });

  // POST /api/mcp/sync — rebuild mcp_stats from current data
  app.post("/sync", (c) => {
    const servers = getMcpServers(db, "30d");
    execWrite(db, () => {
      for (const s of servers) {
        db.prepare(`
          INSERT OR REPLACE INTO mcp_stats (server, tools, total_tokens, error, measured_at)
          VALUES (?,?,?,?,?)
        `).run(s.server, null, null, null, new Date().toISOString());
      }
    });
    return c.json({ synced: servers.length });
  });

  // POST /api/mcp/measure — schema size measurement stub
  app.post("/measure", (c) => {
    // Full schema measurement requires spawning `claude` — deferred to Phase 2
    return c.json({ message: "Schema measurement requires Phase 2 dispatcher", started: false }, 200);
  });

  return app;
}
