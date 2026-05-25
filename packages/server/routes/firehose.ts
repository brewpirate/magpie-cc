import type { Database } from 'bun:sqlite'
import { OpenAPIHono, z } from '@hono/zod-openapi'
import { streamSSE } from 'hono/streaming'
import { defineQuery } from 'zqlite'

const FirehoseRowSchema = z.object({
  id: z.number().int(),
  event_name: z.string().nullable(),
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  timestamp: z.iso.datetime().nullable(),
  mcp_server_name: z.string().nullable(),
  mcp_tool_name: z.string().nullable(),
  error_message: z.string().nullable(),
  cwd: z.string().nullable(),
})

// SSE endpoint — registered as plain app.get() since streamSSE isn't compatible
// with the openapi() handler return type. Documented manually below.
export function firehoseRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  const findMaxOtelId = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ id: z.number().int().nullable() }),
    sql: 'SELECT MAX(id) AS id FROM otel_events',
  })

  app.get('/', (context) => {
    const filterEvent = context.req.query('event_name')

    return streamSSE(context, async (stream) => {
      const BACKFILL_COUNT = 50
      const maxId = findMaxOtelId.one({})?.id ?? 0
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

        const rows = z
          .array(FirehoseRowSchema)
          .parse(db.prepare(query).all(...args))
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
