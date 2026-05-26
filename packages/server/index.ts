import {
  createLogger,
  errorMessage,
  nowIso,
  PinoAdapter,
  setDefaultAdapter,
} from '@helios/core'
import { readFile, statSync } from '@helios/core/fs'
import { OpenAPIHono } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'
import type { Server, ServerWebSocket } from 'bun'
import { serveStatic } from 'hono/bun'
import { cors } from 'hono/cors'
import { z } from 'zod'
import { defineQuery, execWrite } from 'zqlite'
import { config } from './config'
import { getDb } from './db'
import { createDispatcher } from './lib/dispatcher'
import {
  reconcilePendingTasks,
  reconcileRunningOrphans,
} from './lib/dispatcher-reconcile'
import { readLogFilePath } from './lib/logging-config'
import { runRetention } from './lib/retention'
import { materializeSchedules } from './lib/scheduler'
import { syncSessions } from './lib/sync_sessions'
import { syncSkills } from './lib/sync_skills'
import { syncSubagents } from './lib/sync_subagents'
import { writeSystemStateValue } from './lib/system-state'
import { terminalWs } from './lib/terminal_ws'
import {
  buildAuthUri,
  clearTotpSecret,
  generateTotpSecret,
  getTotpSecret,
  setTotpSecret,
  verifyTotpCode,
} from './lib/totp'
import {
  cleanExpiredTotpSessions,
  createTotpSession,
  validateTotpSession,
} from './lib/totp-sessions'
import { accountsRouter } from './routes/accounts'
import { ccSettingsRouter } from './routes/cc_settings'
import {
  configRouter,
  readCorsOrigins,
  readTotpSessionDuration,
} from './routes/config'
import { decisionsRouter } from './routes/decisions'
import { diaryRouter } from './routes/diary'
import { firehoseRouter } from './routes/firehose'
import { healthRouter } from './routes/health'
import { inboxRouter } from './routes/inbox'
import { mcpRouter } from './routes/mcp'
import { observabilityRouter } from './routes/observability'
import { otelRouter } from './routes/otel'
import { projectsRouter } from './routes/projects'
import { schedulesRouter } from './routes/schedules'
import { sessionsRouter } from './routes/sessions'
import { skillsRouter } from './routes/skills'
import { statusRouter } from './routes/status'
import { tagsRouter } from './routes/tags'
import { tasksRouter } from './routes/tasks'
import { tokensRouter } from './routes/tokens'
import { triageRouter } from './routes/triage'

/**
 * Create logger before opening the DB so any throw out of initSchema (e.g.
 * MissingTableError, ColumnTypeMismatchError, TransactionRollbackError from
 * the zqlite migration helpers) is logged with structured context against
 * the resolved path. The proxy logger picks up the file adapter once the
 * DB is open and we read the configured destination.
 */
const serverLogger = createLogger('server')
serverLogger.info({ dbPath: config.dbPath }, 'opening database')
const db = getDb()

/**
 * Heartbeat row for the periodic sync loop — written once per tick so
 * system health checks can observe sync-loop liveness without parsing logs.
 */
const insertSyncHeartbeat = defineQuery({
  db,
  params: z.object({ created_at: z.iso.datetime() }),
  result: z.object({}),
  sql: "INSERT INTO activities (event_type, detail, created_at) VALUES ('sync_loop_heartbeat', '', $created_at)",
})

/**
 * Dashboard `/api/summary` aggregates. Date predicates use SQLite's
 * `'localtime'` modifier so "today" matches the operator's wall clock; for
 * the week query we use UTC `datetime('now', '-7 days')` matching the
 * original behaviour.
 */
const findTodaySessionsSummary = defineQuery({
  db,
  params: z.object({}),
  result: z.object({
    sessions: z.number().int(),
    tokens: z.number().nullable(),
    errors: z.number().nullable(),
  }),
  sql: `SELECT COUNT(*) AS sessions, SUM(total_tokens) AS tokens, SUM(error_count) AS errors
        FROM sessions WHERE DATE(started_at,'localtime')=DATE('now','localtime')`,
})

const findTodayToolCount = defineQuery({
  db,
  params: z.object({}),
  result: z.object({ n: z.number().int() }),
  sql: "SELECT COUNT(*) AS n FROM tool_calls WHERE DATE(ts,'localtime')=DATE('now','localtime')",
})

const findWeekSessionsSummary = defineQuery({
  db,
  params: z.object({}),
  result: z.object({
    sessions: z.number().int(),
    tokens: z.number().nullable(),
  }),
  sql: `SELECT COUNT(*) AS sessions, SUM(total_tokens) AS tokens
        FROM sessions WHERE started_at >= datetime('now','-7 days')`,
})

/**
 * Dispatcher trigger lookup — same shape as routes/tasks.ts's findTaskStatus
 * but local to this module (the routes-level handle isn't exported).
 */
const findTaskStatusForTrigger = defineQuery({
  db,
  params: z.object({ task_id: z.string() }),
  result: z.object({ status: z.string() }),
  sql: 'SELECT status FROM ops_tasks WHERE task_id = $task_id',
})

/**
 * Configure log destination before any request handler runs. The proxy
 * loggers in lib/* will pick up the new adapter on their next call.
 */
const logFilePath = readLogFilePath(db)
if (logFilePath) {
  let resolvedLogPath = logFilePath
  try {
    // facade.statSync returns null on ENOENT (treat as "path doesn't exist
    // yet, pino will create it"); throws on other errors which the catch
    // below handles the same way.
    if (statSync(logFilePath)?.isDirectory) {
      resolvedLogPath = `${logFilePath}/server.log`
    }
  } catch {
    // permission / IO errors — treat as a file path, pino will surface
    // the real problem when it tries to open the file
  }
  setDefaultAdapter(new PinoAdapter({ destinationFile: resolvedLogPath }))
}

const dispatcher = createDispatcher({ db })

// Recover tasks the previous process approved but never enqueued (the commit
// of status='pending' and the in-memory enqueue are not atomic). Runs before
// Bun.serve so the queue reflects DB truth from the first request.
// The function logs its own count + task-id audit trail when it acts.
reconcilePendingTasks({ db, dispatcher })

// Reconcile rows left in status='running' by a previous crash. Any row in
// that state at startup is by definition orphaned — the in-memory `running`
// map is empty in a fresh process, and the child subprocess died with the
// previous server. Each row transitions to status='failed' with a marker so
// the dashboard doesn't show permanently-"running" tasks. See #190.
reconcileRunningOrphans({ db })

const app = new OpenAPIHono()

app.onError((error, context) => {
  serverLogger.error(
    {
      error: error.message,
      path: context.req.path,
      method: context.req.method,
    },
    'Unhandled route error',
  )
  return context.json({ error: 'Internal server error' }, 500)
})

app.use(
  '*',
  cors({
    origin: (origin: string): string => {
      const corsOrigins = readCorsOrigins(db)
      if (corsOrigins === '*') return origin
      const allowed = corsOrigins.split(',').map((origin) => origin.trim())
      return allowed.includes(origin) ? origin : ''
    },
  }),
)

// ---- OTEL ingest (outside /api — Claude Code posts to /v1/*) ----
const v1 = otelRouter(db)
app.route('/v1', v1)

// ---- API routes ----
const api = new OpenAPIHono()
// Health (/, /system/health, /system/state)
api.route('/', healthRouter(db))
/**
 * Observability — must be mounted before sessionsRouter to prevent the sessions
 * /{id} catch-all from intercepting /sessions/cost-by-outcome etc.
 */
const obs = observabilityRouter(db)
api.route('/', obs)
// Sessions (/sessions/*, summary, sync)
api.route('/sessions', sessionsRouter(db, dispatcher))
api.route('/projects', projectsRouter(db))
api.route('/triage', triageRouter(db))
// Top-level endpoints that sessionsRouter exposes at sub-paths need re-mounting
// /api/summary lives in sessionsRouter as GET /summary — access via /api/sessions/summary
// but spec wants /api/summary, so we re-expose it here:
api.get('/summary', (context) => {
  const today = findTodaySessionsSummary.one({}) ?? {
    sessions: 0,
    tokens: null,
    errors: null,
  }
  const toolCount = findTodayToolCount.one({})?.n ?? 0
  const week = findWeekSessionsSummary.one({}) ?? {
    sessions: 0,
    tokens: null,
  }
  return context.json({
    today_sessions: today.sessions ?? 0,
    today_tokens: today.tokens ?? 0,
    today_tools: toolCount,
    today_errors: today.errors ?? 0,
    week_sessions: week.sessions ?? 0,
    week_tokens: week.tokens ?? 0,
  })
})
api.post('/sync', (context) => {
  try {
    syncSessions(db)
  } catch (_e) {
    // background sync — swallow per the existing fire-and-forget contract
  }
  return context.json({ started: true })
})
// Tokens (/api/tokens/*) — paths already include full prefix
api.route('/', tokensRouter(db))
// MCP + Skills + Firehose
api.route('/mcp', mcpRouter(db))
api.route('/skills', skillsRouter(db))
api.route('/firehose', firehoseRouter(db))

// Phase 2 routes
api.route('/tasks', tasksRouter(db, dispatcher))
api.route('/schedules', schedulesRouter(db))
api.route('/decisions', decisionsRouter(db, dispatcher))
api.route('/inbox', inboxRouter(db, dispatcher))
api.route('/diary', diaryRouter(db))
api.route('/tags', tagsRouter(db))
api.route('/cc-settings', ccSettingsRouter())
api.route('/status', statusRouter())
api.route('/accounts', accountsRouter())
api.route('/config', configRouter(db))

// Dispatcher trigger
api.post('/dispatcher/trigger', async (context) => {
  const body = (await context.req.json().catch(() => ({}))) as {
    task_id?: string
  }
  if (!body.task_id) return context.json({ error: 'task_id required' }, 400)
  const task = findTaskStatusForTrigger.one({ task_id: body.task_id })
  if (!task) return context.json({ error: 'not found' }, 404)
  if (task.status !== 'pending')
    return context.json({ error: `task is '${task.status}', not pending` }, 400)
  dispatcher.enqueue(body.task_id)
  return context.json({ triggered: true })
})

// Terminal access (TOTP)
api.get('/terminal/config', (context) => {
  return context.json({ auth: getTotpSecret(db) ? 'totp' : 'none' })
})
api.get('/terminal/totp/status', (context) => {
  return context.json({ configured: Boolean(getTotpSecret(db)) })
})
api.post('/terminal/totp/setup', (context) => {
  // Generates a fresh secret WITHOUT persisting. Caller verifies a code first
  // via /terminal/totp/confirm to prove the authenticator was successfully seeded.
  const secret = generateTotpSecret()
  return context.json({ secret, uri: buildAuthUri(secret) })
})
api.post('/terminal/totp/confirm', async (context) => {
  const body = (await context.req.json().catch(() => null)) as {
    secret?: string
    code?: string
  } | null
  if (!(body?.secret && body?.code))
    return context.json({ error: 'secret and code required' }, 400)
  if (!verifyTotpCode(body.secret, body.code))
    return context.json({ error: "code didn't verify" }, 400)
  setTotpSecret(db, body.secret)
  return context.json({ ok: true as const })
})
api.post('/terminal/totp/disable', (context) => {
  clearTotpSecret(db)
  return context.json({ ok: true as const })
})
// Verify a TOTP code at runtime and issue a session token so callers don't
// need to re-enter a code for each reconnect within the configured window.
api.post('/terminal/totp/verify', async (context) => {
  const body = (await context.req.json().catch(() => null)) as {
    code?: string
  } | null
  if (!body?.code) return context.json({ error: 'code required' }, 400)
  const secret = getTotpSecret(db)
  if (!secret) return context.json({ error: 'totp not configured' }, 401)
  if (!verifyTotpCode(secret, body.code))
    return context.json({ error: 'invalid code' }, 401)
  const durationMinutes = readTotpSessionDuration(db)
  const session = createTotpSession(db, durationMinutes)
  return context.json(session)
})

// Emergency stop
api.post('/system/emergency-stop', async (context) => {
  const body = (await context.req.json().catch(() => ({}))) as {
    task_id?: string
  }
  if (body.task_id) {
    dispatcher.emergencyStop(body.task_id)
    return context.json({ ok: true, stopped: [body.task_id] })
  }
  dispatcher.emergencyStopAll()
  return context.json({ ok: true, stopped: 'all' })
})
api.get('/system/emergency-stop/status', (context) => {
  return context.json({
    running: dispatcher.runningCount(),
    queued: dispatcher.queueDepth(),
  })
})

app.route('/api', api)

// ---- OpenAPI spec + Scalar UI ----
app.doc('/api/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'Command Centre API',
    version: '0.1.0',
    description: 'Local Claude Code observability + mission control dashboard',
  },
  servers: [{ url: `http://${config.host}:${config.port}` }],
})
app.get(
  '/api/docs',
  Scalar({
    url: '/api/openapi.json',
    pageTitle: 'Command Centre',
  }),
)

// ---- Serve UI ----
const uiDistPath: string = new URL('../dashboard/dist', import.meta.url)
  .pathname
app.use('/*', serveStatic({ root: uiDistPath }))
// API routes that reach notFound are genuine typos — return JSON, not HTML.
// Non-API routes fall through to index.html so the client-side router handles them.
app.notFound(async (context) => {
  if (context.req.path.startsWith('/api/')) {
    return context.json({ error: 'not found' }, 404)
  }
  const html = await readFile(`${uiDistPath}/index.html`)
  return context.html(html)
})

// ---- Background loops ----
let syncRunning = false
setInterval(async () => {
  if (syncRunning) return
  syncRunning = true
  try {
    const syncResult = syncSessions(db)
    writeSystemStateValue(db, 'last_sync_result', JSON.stringify(syncResult))
    // Subagent sync runs after main sync so tool_calls is populated for the
    // parent_tool_use_id correlation.
    await syncSubagents(db)
    execWrite(db, () => {
      insertSyncHeartbeat.run({ created_at: nowIso() })
    })
  } catch (error) {
    serverLogger.warn({ error: errorMessage(error) }, 'sync loop error')
  } finally {
    syncRunning = false
  }
}, config.syncIntervalMs)

// Schedule materializer — runs every 60s. Errors (incl. zqlite's
// TransactionRollbackError signalling DB indeterminate state) are logged but
// don't crash the loop.
setInterval(() => {
  try {
    materializeSchedules(db)
  } catch (error) {
    serverLogger.warn(
      { error: errorMessage(error) },
      'schedule materialization failed',
    )
  }
}, 60_000)

// TOTP session cleanup — runs every 5 minutes
const TOTP_SESSION_CLEANUP_INTERVAL = 5 * 60 * 1000
cleanExpiredTotpSessions(db)
setInterval(() => {
  try {
    cleanExpiredTotpSessions(db)
  } catch (error) {
    serverLogger.warn(
      { error: errorMessage(error) },
      'totp session cleanup failed',
    )
  }
}, TOTP_SESSION_CLEANUP_INTERVAL)

// Nightly retention check (every 4h, only deletes if CC_RETENTION_*_DAYS > 0)
setInterval(
  () => {
    try {
      const summary = runRetention(db)
      if (summary.otelDeleted + summary.toolCallsDeleted > 0) {
        serverLogger.info(
          {
            otelDeleted: summary.otelDeleted,
            toolCallsDeleted: summary.toolCallsDeleted,
          },
          'retention deleted records',
        )
      }
    } catch (error) {
      serverLogger.warn(
        { error: errorMessage(error) },
        'retention check failed',
      )
    }
  },
  4 * 60 * 60 * 1000,
)

// Initial sync on startup
try {
  syncSessions(db)
  await syncSkills(db)
} catch (_e) {
  // startup sync — swallow per the existing fire-and-forget contract
}

const httpServer = Bun.serve<{ sid: string }, never>({
  port: config.port,
  hostname: config.host,
  fetch(
    request: Request,
    server: Server<{ sid: string }>,
  ): Response | Promise<Response> | undefined {
    const url = new URL(request.url)
    if (url.pathname === '/ws/terminal') {
      // TOTP gate (only when a secret is configured)
      const secret = getTotpSecret(db)
      if (secret) {
        const sessionToken = url.searchParams.get('session_token')
        const totpCode = url.searchParams.get('totp')
        const isValid =
          (sessionToken && validateTotpSession(db, sessionToken)) ||
          (totpCode && verifyTotpCode(secret, totpCode))
        if (!isValid) {
          return new Response('totp required', { status: 401 })
        }
      }
      const sid = url.searchParams.get('sid') ?? crypto.randomUUID()
      if (server.upgrade(request, { data: { sid } })) return // WebSocket handed off
      return new Response('expected websocket upgrade', { status: 426 })
    }
    return app.fetch(request, server)
  },
  websocket: {
    open(ws: ServerWebSocket<{ sid: string }>): void {
      terminalWs.open(ws)
    },
    message(
      ws: ServerWebSocket<{ sid: string }>,
      payload: string | Buffer,
    ): void {
      terminalWs.message(ws, payload)
    },
    close(ws: ServerWebSocket<{ sid: string }>): void {
      terminalWs.close(ws)
    },
  },
})

console.log(
  `Server running at http://${httpServer.hostname}:${httpServer.port}`,
)
