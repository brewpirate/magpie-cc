/**
 * Example: full session table using every zqlite feature.
 * Run with: bun examples/sessions.ts
 */
import { Database } from 'bun:sqlite'
import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  defineQuery,
  execWrite,
  migrate,
  zJsonSchema,
  zodToSqliteDDL,
} from '../src/index'

// ── Schema ────────────────────────────────────────────────────────────────────

const SessionSchema = z.object({
  session_id: z.string(),
  cwd: z.string(),
  model: z.string(),
  total_tokens: z.number().int().nonnegative(),
  is_active: z.boolean(),
  started_at: z.date().optional(),
  metadata: zJsonSchema(
    z.object({ version: z.number(), tags: z.array(z.string()) }),
  ).optional(),
})

export type Session = z.infer<typeof SessionSchema>

const SessionInsertSchema = createInsertSchema(SessionSchema, {
  model: (schema: z.ZodString) => schema.min(1).max(100),
})

const SessionUpdateSchema = createUpdateSchema(SessionSchema).extend({
  session_id: z.string(),
})

// ── DDL ───────────────────────────────────────────────────────────────────────

const CREATE_SESSIONS = zodToSqliteDDL({
  table: 'sessions',
  schema: SessionSchema,
  primaryKey: ['session_id'],
})

// ── Database setup ────────────────────────────────────────────────────────────

const db = new Database(':memory:')
db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')

migrate(db, [{ version: 1, up: CREATE_SESSIONS }])

// ── Queries ───────────────────────────────────────────────────────────────────

const findSession = defineQuery({
  db,
  params: z.object({ session_id: z.string() }),
  result: SessionSchema,
  sql: 'SELECT * FROM sessions WHERE session_id = $session_id',
})

const listSessions = defineQuery({
  db,
  params: z.object({}),
  result: SessionSchema,
  sql: 'SELECT * FROM sessions ORDER BY started_at DESC',
})

const insertSession = defineQuery({
  db,
  params: SessionInsertSchema,
  result: z.object({ session_id: z.string() }),
  sql: `INSERT INTO sessions (session_id, cwd, model, total_tokens, is_active, started_at, metadata)
        VALUES ($session_id, $cwd, $model, $total_tokens, $is_active, $started_at, $metadata)
        RETURNING session_id`,
})

const updateSession = defineQuery({
  db,
  params: SessionUpdateSchema,
  result: SessionSchema,
  sql: `UPDATE sessions SET is_active = $is_active, model = $model
        WHERE session_id = $session_id RETURNING *`,
})

// ── Usage ─────────────────────────────────────────────────────────────────────

execWrite(db, () => {
  insertSession.one({
    session_id: 'sess_001',
    cwd: '/home/user/project',
    model: 'claude-sonnet-4-6',
    total_tokens: 1200,
    is_active: true,
    started_at: new Date(),
    metadata: { version: 1, tags: ['demo', 'example'] },
  })
})

const session = findSession.one({ session_id: 'sess_001' })
console.log('Found:', session)

const updated = execWrite(db, () =>
  updateSession.one({
    session_id: 'sess_001',
    is_active: false,
    model: 'claude-opus-4-7',
  }),
)
console.log('Updated:', updated)

const all = listSessions.all({})
console.log('All sessions:', all.length)
