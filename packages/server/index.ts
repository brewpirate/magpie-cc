import {
  createLogger,
  errorMessage,
  nowIso,
  PinoAdapter,
  setDefaultAdapter,
} from '@magpie/core'
import { existsSync, readFile, renameFileSync, statSync } from '@magpie/core/fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { OpenAPIHono } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'
import type { Server, ServerWebSocket } from 'bun'
import { serveStatic } from 'hono/bun'
import { cors } from 'hono/cors'
import { z } from 'zod'
import { defineWrite } from 'zqlite'
import { config } from './config'
import { getDb } from './db'
import {
  backfillAccountsFromJson,
  bootstrapActiveSwitch,
} from './lib/accounts/backfill'
import { captureActiveAccountUsage } from './lib/accounts/usage'
import { createAnthropicClient } from './lib/anthropic/client'
import { createOpsConfig } from './lib/config/ops-config'
import { createDispatcher } from './lib/dispatcher'
import {
  reconcilePendingTasks,
  reconcileRunningOrphans,
} from './lib/dispatcher-reconcile'
import { readLogFilePath } from './lib/logging-config'
import { scheduleManagedLoop } from './lib/managed-loop'
import { runRetention } from './lib/retention'
import { materializeSchedules } from './lib/scheduler'
import { syncSessions } from './lib/sync_sessions'
import { syncSkills } from './lib/sync_skills'
import { syncSubagents } from './lib/sync_subagents'
import { writeSystemStateValue } from './lib/system-state'
import { terminalWs } from './lib/terminal_ws'
import { getTotpSecret, verifyTotpCode } from './lib/totp'
import {
  cleanExpiredTotpSessions,
  validateTotpSession,
} from './lib/totp-sessions'
import { accountsRouter } from './routes/accounts'
import { ccSettingsRouter } from './routes/cc_settings'
import { configRouter, readCorsOrigins } from './routes/config'
import { decisionsRouter } from './routes/decisions'
import { fieldNotesRouter } from './routes/field-notes'
import { dispatcherRouter } from './routes/dispatcher'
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
import { dashboardPagesRouter } from './routes/dashboard-pages'
import { pageTemplatesRouter } from './routes/page-templates'
import { statusRouter } from './routes/status'
import { summaryRouter } from './routes/summary'
import { tagsRouter } from './routes/tags'
import { tasksRouter } from './routes/tasks'
import { terminalRouter } from './routes/terminal'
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
/**
 * The process-wide SQLite singleton — opened once here at the entry point and
 * injected into every router and lib function (the dependency-injection seam).
 */
const db = getDb()

/**
 * One-shot, idempotent migration of the legacy on-disk "diary" directory to its
 * "field notes" name (the Diary → Field Notes rename, #219). The markdown files
 * are the canonical store, so the directory must be moved on disk — there is no
 * DB table to migrate. Runs before any route is mounted so the field-notes route
 * reads from the renamed location on the first request.
 *
 *   - legacy `~/.claude/diary` present AND target absent → atomic rename.
 *   - both present → skip and warn (a human reconciles the split manually).
 *   - legacy absent → no-op (the steady state on every boot after the first).
 */
function migrateLegacyDiaryDirectory(): void {
  const startupLogger = createLogger('startup')
  const legacyDiaryDir = join(homedir(), '.claude', 'diary')
  const fieldNotesDir: string = config.magpieFieldNotesDir
  if (!existsSync(legacyDiaryDir)) return
  if (existsSync(fieldNotesDir)) {
    startupLogger.warn(
      { legacyDiaryDir, fieldNotesDir },
      'both legacy diary and field-notes directories exist — skipping migration, reconcile manually',
    )
    return
  }
  // renameFileSync is the facade's atomic rename (same-volume rename(2)); the
  // sync variant is correct here because this is a module-init path that must
  // complete before route mount.
  renameFileSync(legacyDiaryDir, fieldNotesDir)
  startupLogger.info(
    { legacyDiaryDir, fieldNotesDir },
    'migrated legacy diary directory to field-notes',
  )
}
migrateLegacyDiaryDirectory()

/**
 * Operational-config store (issue #339) — refresh-interval buckets, server task
 * cadences, and the Anthropic rate cap, resolved from `system_state` over env
 * over core defaults and cached in memory. Constructed once here and injected
 * into the background loops, the config route, and the Anthropic client so a
 * saved change takes effect live without a restart.
 */
const opsConfig = createOpsConfig(db)

/**
 * Controlled Anthropic transport seam (issue #339). Every upstream Anthropic
 * call (usage limits, NL schedule parsing) goes through this one client, which
 * applies single-flight, a proactive per-credential rate cap (read live from
 * opsConfig), and 429 backoff. Constructed once and injected like db/opsConfig.
 */
const anthropic = createAnthropicClient({
  getConfig: () => opsConfig.read().anthropic,
})

// One-shot migration of the legacy claude-switch catalog into SQLite
// (issue #306, Phase 1) — pulls both metadata (`accounts.json`) and per-slot
// OAuth credentials (`account<id>.credentials.json`) into the `accounts`
// table. Idempotent — no-op once the table is populated, and never touches
// the legacy files. Failure is non-fatal: the catalog stays empty and the
// dashboard shows its "not configured" state.
await backfillAccountsFromJson({
  db,
  switchDir: config.claudeSwitchDir,
}).catch((error) => {
  serverLogger.warn({ error: errorMessage(error) }, 'accounts backfill failed')
})

// Seed the switch log with the currently-active account (issue #306, Phase 2)
// so per-turn attribution resolves from boot onward. Idempotent; non-fatal.
await bootstrapActiveSwitch({
  db,
  switchDir: config.claudeSwitchDir,
}).catch((error) => {
  serverLogger.warn(
    { error: errorMessage(error) },
    'switch-log bootstrap failed',
  )
})

/**
 * Heartbeat row for the periodic sync loop — written once per tick so
 * system health checks can observe sync-loop liveness without parsing logs.
 */
const insertSyncHeartbeat = defineWrite({
  db,
  params: z.object({ created_at: z.iso.datetime() }),
  sql: "INSERT INTO activities (event_type, detail, created_at) VALUES ('sync_loop_heartbeat', '', $created_at)",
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

/**
 * Single process-wide task dispatcher, threaded into the routers that enqueue
 * or stop tasks. Created after the reconcile steps below run against DB truth.
 */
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

/**
 * Root Hono application — carries the global CORS + onError middleware and
 * hosts the `/v1` OTEL ingest, the `/api` sub-app, the OpenAPI docs, and the
 * static UI fallback. Handed to `Bun.serve` as the HTTP fetch handler.
 */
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
/**
 * OTLP ingest router mounted at `/v1`, deliberately outside the `/api` tree
 * because Claude Code's OTEL exporter posts to the standard `/v1/logs` and
 * `/v1/metrics` paths and can't be reconfigured to use an `/api` prefix.
 */
const v1 = otelRouter(db)
app.route('/v1', v1)

// ---- API routes ----
/**
 * Sub-app holding every `/api/*` route. Mounted onto `app` under `/api` once
 * all routers are attached; kept separate from the OTEL `/v1` surface so the
 * CORS + error middleware on `app` wraps both without route-prefix collisions.
 */
const api = new OpenAPIHono()
// Health (/, /system/health, /system/state)
api.route('/', healthRouter(db))
/**
 * Observability — must be mounted before sessionsRouter to prevent the sessions
 * /{id} catch-all from intercepting /sessions/cost-by-outcome etc.
 */
const obs = observabilityRouter(db)
api.route('/', obs)
// Sessions (/sessions/*)
api.route('/sessions', sessionsRouter(db, dispatcher))
api.route('/projects', projectsRouter(db))
api.route('/triage', triageRouter(db))
// Dashboard main-page aggregates: GET /api/summary, POST /api/sync.
api.route('/', summaryRouter(db))
// Tokens (/api/tokens/*) — paths already include full prefix
api.route('/', tokensRouter(db))
// MCP + Skills + Firehose
api.route('/mcp', mcpRouter(db))
api.route('/skills', skillsRouter(db))
api.route('/firehose', firehoseRouter(db))

// Phase 2 routes
api.route('/tasks', tasksRouter(db, dispatcher))
api.route('/schedules', schedulesRouter(db, anthropic))
api.route('/decisions', decisionsRouter(db, dispatcher))
api.route('/inbox', inboxRouter(db, dispatcher))
api.route('/field-notes', fieldNotesRouter(db))
api.route('/tags', tagsRouter(db))
api.route('/dashboard-pages', dashboardPagesRouter(db))
api.route('/page-templates', pageTemplatesRouter(db))
api.route('/cc-settings', ccSettingsRouter())
api.route('/status', statusRouter())
api.route('/accounts', accountsRouter(db, anthropic))
api.route('/config', configRouter(db, opsConfig))

// Dispatcher controls: trigger + emergency-stop (per-task and stop-all).
api.route('/', dispatcherRouter(db, dispatcher))
// Terminal access (TOTP setup / confirm / verify / disable + config probe).
api.route('/', terminalRouter(db))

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
/**
 * Absolute path to the built dashboard SPA, resolved relative to this module so
 * it's correct regardless of the process working directory. Static assets are
 * served from here and unmatched non-API routes fall through to its index.html.
 */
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
// All five loops run via scheduleManagedLoop: a self-rescheduling timer that
// re-reads its interval from the injected opsConfig each cycle, so an operator
// editing a cadence on the config page takes effect on the next tick with no
// restart (issue #339). The helper carries the overlap guard + swallow-and-log
// posture the loops previously hand-rolled (see async-patterns.md).

scheduleManagedLoop({
  name: 'sync',
  getIntervalMs: () => opsConfig.read().serverTasks.sync,
  tick: async () => {
    const syncResult = syncSessions(db)
    writeSystemStateValue(db, 'last_sync_result', JSON.stringify(syncResult))
    // Subagent sync runs after main sync so tool_calls is populated for the
    // parent_tool_use_id correlation.
    await syncSubagents(db)
    insertSyncHeartbeat.runInTransaction({ created_at: nowIso() })
  },
})

// Account usage-snapshot capture (issue #306, Phase 3). The default cadence is
// well inside the usage cache's TTL, so this adds at most one Anthropic call
// per cache window — independent of dashboard polling.
scheduleManagedLoop({
  name: 'usage-capture',
  getIntervalMs: () => opsConfig.read().serverTasks.usageCapture,
  tick: async () => {
    await captureActiveAccountUsage(db, anthropic)
  },
})

// Schedule materializer — turns due schedules into tasks.
scheduleManagedLoop({
  name: 'schedule-materialize',
  getIntervalMs: () => opsConfig.read().serverTasks.scheduleMaterialize,
  tick: () => {
    materializeSchedules(db)
  },
})

// TOTP session-cleanup sweep — purges expired terminal-auth sessions so they
// don't accumulate. Run once immediately at startup, then on the loop cadence.
cleanExpiredTotpSessions(db)
scheduleManagedLoop({
  name: 'totp-cleanup',
  getIntervalMs: () => opsConfig.read().serverTasks.totpCleanup,
  tick: () => {
    cleanExpiredTotpSessions(db)
  },
})

// Retention check — only deletes if CC_RETENTION_*_DAYS > 0.
scheduleManagedLoop({
  name: 'retention',
  getIntervalMs: () => opsConfig.read().serverTasks.retention,
  tick: () => {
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
  },
})

// Initial sync on startup
try {
  syncSessions(db)
  await syncSkills(db)
} catch (_e) {
  // startup sync — swallow per the existing fire-and-forget contract
}

/**
 * The running Bun HTTP+WebSocket server. The custom `fetch` intercepts the
 * `/ws/terminal` upgrade (TOTP-gated) before delegating everything else to the
 * Hono `app`; the `websocket` handlers forward to the terminal WS module.
 */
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
