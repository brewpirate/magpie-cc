import type { Database } from 'bun:sqlite'
import { OpenAPIHono } from '@hono/zod-openapi'
import { streamSSE } from 'hono/streaming'

// SSE endpoint — registered as plain app.get() since streamSSE isn't compatible
// with the openapi() handler return type. Documented manually below.
export function firehoseRouter(db: Database) {
  const app = new OpenAPIHono()

  app.get('/', (c) => {
    const filterEvent = c.req.query('event_name')

    return streamSSE(c, async (stream) => {
      const BACKFILL_COUNT = 50
      const lastRow = db
        .prepare('SELECT MAX(id) AS id FROM otel_events')
        .get() as { id: number | null }
      const maxId = lastRow.id ?? 0
      let lastId = Math.max(0, maxId - BACKFILL_COUNT)
      const deadline = Date.now() + 30 * 60 * 1000

      while (Date.now() < deadline) {
        let query =
          'SELECT e.id, e.event_name, e.session_id, e.tool_name, e.timestamp, e.mcp_server_name, e.mcp_tool_name, e.error_message, s.cwd FROM otel_events e LEFT JOIN sessions s ON s.session_id = e.session_id WHERE e.id > ?'
        const args: (string | number | boolean | null)[] = [lastId]
        if (filterEvent) {
          query += ' AND event_name=?'
          args.push(filterEvent)
        }
        query += ' ORDER BY id ASC LIMIT 50'

        const rows = db.prepare(query).all(...args) as Array<{
          id: number
          [k: string]: unknown
        }>
        for (const row of rows) {
          await stream.writeSSE({
            data: JSON.stringify(row),
            id: String(row.id),
          })
          lastId = row.id
        }
        await stream.sleep(3000)
      }
    })
  })

  return app
}
