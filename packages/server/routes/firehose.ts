import { OpenAPIHono, z } from '@hono/zod-openapi'
import { streamSSE } from 'hono/streaming'
import { defineQuery, type SqliteAdapter } from 'zqlite'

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

/**
 * SSE endpoint — registered as plain app.get() since streamSSE isn't compatible
 * with the openapi() handler return type. Documented manually below.
 */
export function firehoseRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const findMaxOtelId = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ id: z.number().int().nullable() }),
    sql: 'SELECT MAX(id) AS id FROM otel_events',
  })

  // Two query shapes per the database-access.md "Dynamic SQL" rule —
  // one handle per WHERE-clause combination, not raw db.prepare() with
  // concatenated SQL. `findFirehoseRowsAll` is the unfiltered shape;
  // `findFirehoseRowsByEvent` filters by event_name.
  const FIREHOSE_SELECT_COLUMNS = `
    e.id, e.event_name, e.session_id, e.tool_name, e.timestamp,
    e.mcp_server_name, e.mcp_tool_name, e.error_message, s.cwd
  `
  const FIREHOSE_FROM_CLAUSE = `
    FROM otel_events e
    LEFT JOIN sessions s ON s.session_id = e.session_id
  `

  const findFirehoseRowsAll = defineQuery({
    db,
    params: z.object({ last_id: z.number().int() }),
    result: FirehoseRowSchema,
    sql: `SELECT ${FIREHOSE_SELECT_COLUMNS} ${FIREHOSE_FROM_CLAUSE}
          WHERE e.id > $last_id
          ORDER BY e.id ASC
          LIMIT 50`,
  })

  const findFirehoseRowsByEvent = defineQuery({
    db,
    params: z.object({ last_id: z.number().int(), event_name: z.string() }),
    result: FirehoseRowSchema,
    sql: `SELECT ${FIREHOSE_SELECT_COLUMNS} ${FIREHOSE_FROM_CLAUSE}
          WHERE e.id > $last_id AND e.event_name = $event_name
          ORDER BY e.id ASC
          LIMIT 50`,
  })

  app.get('/', (context) => {
    const filterEvent = context.req.query('event_name')

    return streamSSE(context, async (stream) => {
      const BACKFILL_COUNT = 50
      const maxId = findMaxOtelId.one({})?.id ?? 0
      let lastId = Math.max(0, maxId - BACKFILL_COUNT)
      const deadline = Date.now() + 30 * 60 * 1000

      while (Date.now() < deadline) {
        const rows = filterEvent
          ? findFirehoseRowsByEvent.all({
              last_id: lastId,
              event_name: filterEvent,
            })
          : findFirehoseRowsAll.all({ last_id: lastId })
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
