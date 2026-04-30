import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Database } from "bun:sqlite";

export function firehoseRouter(db: Database) {
  const app = new Hono();

  // SSE stream of recent OTEL events, polling every 3s
  app.get("/", (c) => {
    const filterEvent = c.req.query("event_name");

    return streamSSE(c, async (stream) => {
      // Track last seen id to avoid re-sending
      const lastRow = db.prepare("SELECT MAX(id) AS id FROM otel_events").get() as { id: number | null };
      let lastId = lastRow.id ?? 0;

      const deadline = Date.now() + 30 * 60 * 1000; // 30 min max

      while (Date.now() < deadline) {
        let query = "SELECT id, event_name, session_id, tool_name, timestamp, mcp_server_name, mcp_tool_name, error_message FROM otel_events WHERE id > ?";
        const args: unknown[] = [lastId];
        if (filterEvent) { query += " AND event_name=?"; args.push(filterEvent); }
        query += " ORDER BY id ASC LIMIT 50";

        const rows = db.prepare(query).all(...args) as Array<{ id: number; [k: string]: unknown }>;

        for (const row of rows) {
          await stream.writeSSE({ data: JSON.stringify(row), id: String(row.id) });
          lastId = row.id;
        }

        await stream.sleep(3000);
      }
    });
  });

  return app;
}
