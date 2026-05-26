import {
  createLogger,
  ErrorSchema,
  errorMessage,
  LiveSessionSchema,
  nowIso,
  RenameSessionBody,
  SessionBranchSchema,
  SessionForkInfoSchema,
  SessionGitBranchSchema,
  SessionLineageSummarySchema,
  SessionPrSchema,
  SessionSchema,
  SubagentSchema,
  ToolCallSchema,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { streamSSE } from 'hono/streaming'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'
import type { Dispatcher } from '../lib/dispatcher'
import { getLiveSessionState, getLiveSessions } from '../lib/live_sessions'
import {
  CountRowSchema,
  createFindRunningTaskForSession,
} from '../lib/queries/common'
import {
  getSessionOutcomes,
  getSessionsByProject,
  listSessions,
} from '../lib/queries/session-stats'
import { attachTagsToSessions } from '../lib/queries/session-tags'
import { readSession, readSubagent } from '../lib/session_reader'
import { syncSessions } from '../lib/sync_sessions'

const ProjectRowSchema = z.object({
  cwd: z.string(),
  session_count: z.number().int(),
  last_active: z.iso.datetime().nullable(),
})

const CwdRowSchema = z.object({ cwd: z.string().nullable() })

const SessionTimelineWindowRowSchema = z.object({
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
})

/** Row shape for {@link findSessionDescendants} (recursive CTE result). */
const SessionDescendantRowSchema = z.object({
  session_id: z.string(),
  depth: z.number().int(),
  first_branch_id: z.string(),
})

/**
 * Raw row shape for {@link findSessionBranches} — pre-mapping. The route
 * adds `nested_count` after the query and re-validates the full shape
 * through {@link SessionBranchSchema}.
 */
const SessionBranchRowSchema = z.object({
  session_id: z.string(),
  started_at: z.iso.datetime().nullable(),
  message_uuid: z.string(),
  title: z.string().nullable(),
  last_event_ts: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  user_title: z.string().nullable(),
})

/**
 * Raw row shape for {@link findSessionGitBranches} — pre-mapping.
 * `is_last_active` arrives as 0/1 from SQLite; the route coerces it to
 * boolean before parsing through {@link SessionGitBranchSchema}.
 */
const SessionGitBranchRowSchema = z.object({
  git_branch: z.string(),
  first_seen_at: z.iso.datetime(),
  last_seen_at: z.iso.datetime(),
  is_last_active: z.number().int(),
})

/**
 * Row shape for the session-detail SELECT (`SELECT s.*, o.user_title …`). We
 * type the three columns the route actually reads off the raw row and rely on
 * `z.looseObject` to pass every other `sessions` column through unchanged so
 * `attachTagsToSessions` (which spreads the row) and the downstream
 * `z.record(...).parse(withTags)` step still see the full session.
 */
const SessionDetailRowSchema = z.looseObject({
  session_id: z.string(),
  forked_from_session_id: z.string().nullable(),
  forked_from_message_uuid: z.string().nullable(),
})

/** Row shape for the tool_calls SELECT used in {@link getSessionDetail} + timeline. */
const ToolCallRowSchema = z.object({
  tool_use_id: z.string(),
  tool_name: z.string(),
  ts: z.iso.datetime(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})

/** Row shape for the EXISTS check on `sessions.session_id`. */
const SessionExistsRowSchema = z.object({ exists_row: z.number().int() })

/** Row shape for {@link findSessionPrs} — pull request references for a session. */
const SessionPrRowSchema = z.object({
  pr_repository: z.string(),
  pr_number: z.number().int(),
  pr_url: z.string(),
  first_seen_at: z.iso.datetime(),
})

/** Row shape for the subagent_sessions SELECT used by {@link getSessionSubagents}. */
const SubagentRowSchema = z.object({
  agent_id: z.string(),
  parent_tool_use_id: z.string().nullable(),
  agent_type: z.string().nullable(),
  description: z.string().nullable(),
  cwd: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  duration_ms: z.number().nullable(),
  event_count: z.number().int(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
})

/** Picked subagent fields for {@link getSessionTimeline}. */
const SubagentSummaryRowSchema = z.object({
  agent_id: z.string(),
  parent_tool_use_id: z.string().nullable(),
  agent_type: z.string().nullable(),
  description: z.string().nullable(),
  total_tokens: z.number(),
})

/** Row shape for {@link findSessionById} — explicit columns + the EXISTS flag. */
const SessionByIdRowSchema = z.object({
  session_id: z.string(),
  source: z.string().nullable(),
  cwd: z.string().nullable(),
  git_branch: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  last_event_ts: z.iso.datetime().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  error_count: z.number(),
  stop_reason: z.string().nullable(),
  title: z.string().nullable(),
  forked_from_session_id: z.string().nullable(),
  forked_from_message_uuid: z.string().nullable(),
  has_branches: z.number().int(),
  user_title: z.string().nullable(),
})

/** Row shape for the tag-existence point lookup. */
const TagIdRowSchema = z.object({ tag_id: z.string() })

const logger = createLogger('sessions')

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/**
 * agent_id is the hex part of the JSONL filename (`agent-<hex>.jsonl`) — the
 * `agent-` prefix is stripped at ingest in sync_subagents.ts, so the regex
 * matches the bare hex.
 */
const AGENT_ID_RE = /^[0-9a-f]{1,64}$/i

/**
 * Cycle guard on the recursive ancestor / descendant CTEs in the session
 * detail route (issue #180). Claude Code's CLI never produces cyclic
 * `forked_from_session_id` chains in practice; this bound exists so a
 * corrupt row pair can't drive the recursion to fill memory. Deep enough
 * to cover any realistic fork tree.
 */
const MAX_LINEAGE_DEPTH = 16

const RangeQuerySchema = z.object({
  range: z.enum(['today', '24h', '7d', '30d']).optional().default('7d'),
})

const getSessions = createRoute({
  method: 'get',
  path: '/',
  tags: ['Sessions'],
  summary: 'Paginated session list',
  request: {
    query: z.object({
      page: z.coerce.number().min(1).optional().default(1),
      limit: z.coerce.number().min(1).max(200).optional().default(50),
      range: z
        .enum(['today', '24h', '7d', '30d', 'all'])
        .optional()
        .default('30d'),
      source: z.string().optional(),
      model: z.string().optional(),
      has_errors: z.enum(['true', 'false']).optional(),
      // Comma-separated tag slugs; AND semantics (every slug must match).
      // Example: `?tag=bug-fix,project-x`. Issue #113.
      tag: z.string().optional(),
      // Whitelisted sort orders — see SessionSort in session-stats.ts.
      // Default is `recent` (started_at DESC).
      sort: z
        .enum(['recent', 'duration_desc', 'tokens_desc'])
        .optional()
        .default('recent'),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            total: z.number(),
            page: z.number(),
            limit: z.number(),
            sessions: z.array(SessionSchema),
          }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

const getLive = createRoute({
  method: 'get',
  path: '/live',
  tags: ['Sessions'],
  summary: 'Sessions active in last 5 minutes',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ sessions: z.array(LiveSessionSchema) }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

const getLiveState = createRoute({
  method: 'get',
  path: '/live/{sid}/state',
  tags: ['Sessions'],
  summary: 'Current live session state',
  request: { params: z.object({ sid: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            state: z.string().nullable(),
            current_tool: z.string().nullable(),
            updated_at: z.iso.datetime(),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid UUID',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const getOutcomes = createRoute({
  method: 'get',
  path: '/outcomes',
  tags: ['Sessions'],
  summary: 'Session outcome breakdown by day',
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            daily: z.array(
              z.object({
                date: z.string(),
                errored: z.number(),
                rate_limited: z.number(),
                truncated: z.number(),
                unfinished: z.number(),
                ok: z.number(),
                total: z.number(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getByProject = createRoute({
  method: 'get',
  path: '/by-project',
  tags: ['Sessions'],
  summary: 'Sessions grouped by project (cwd)',
  request: { query: RangeQuerySchema },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            projects: z.array(
              z.object({
                cwd: z.string(),
                session_count: z.number(),
                effective_tokens: z.number().nullable(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getProjectList = createRoute({
  method: 'get',
  path: '/projects/list',
  tags: ['Sessions'],
  summary: 'All distinct project cwds sorted by recent activity',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            projects: z.array(
              z.object({
                cwd: z.string(),
                session_count: z.number(),
                last_active: z.iso.datetime().nullable(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getSessionDetail = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Sessions'],
  summary: 'Session detail with tool timeline and fork lineage',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session: z.record(z.string(), z.unknown()),
            tools: z.array(z.record(z.string(), z.unknown())),
            /** Issue #175 — immediate-parent pointer; NULL for root sessions. */
            forked_from: SessionForkInfoSchema.nullable(),
            /** Issue #175 — sessions that were forked from this one. */
            branches: z.array(SessionBranchSchema),
            /** Issue #178 — every unique gitBranch value seen in this session's events. */
            git_branches: z.array(SessionGitBranchSchema),
            /** Issue #179 — pull requests referenced via `pr-link` events. */
            prs: z.array(SessionPrSchema),
            /** Issue #180 — recursive ancestor/descendant counts + max depth. */
            lineage_summary: SessionLineageSummarySchema,
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid UUID',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

const getSessionSubagents = createRoute({
  method: 'get',
  path: '/{id}/subagents',
  tags: ['Sessions'],
  summary: 'Subagent (Task tool) sessions spawned by this session',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            subagents: z.array(SubagentSchema),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

const getSubagentConversation = createRoute({
  method: 'get',
  path: '/{id}/subagents/{agent_id}/conversation',
  tags: ['Sessions'],
  summary: "Subagent's full event stream, on-demand from its JSONL",
  request: {
    params: z.object({ id: z.string(), agent_id: z.string() }),
    query: z.object({
      from: z.iso.datetime().optional(),
      to: z.iso.datetime().optional(),
      limit: z.coerce.number().int().min(1).max(5000).optional().default(2000),
      offset: z.coerce.number().int().min(0).optional().default(0),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            agent_id: z.string(),
            parent_session_id: z.string(),
            cwd: z.string().nullable(),
            total: z.number(),
            events: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Subagent not found',
    },
  },
})

const getSessionConversation = createRoute({
  method: 'get',
  path: '/{id}/conversation',
  tags: ['Sessions'],
  summary: 'Full event stream for a session, on-demand from JSONL',
  request: {
    params: z.object({ id: z.string() }),
    query: z.object({
      from: z
        .string()
        .datetime()
        .optional()
        .describe('ISO timestamp lower bound (inclusive)'),
      to: z
        .string()
        .datetime()
        .optional()
        .describe('ISO timestamp upper bound (inclusive)'),
      limit: z.coerce.number().int().min(1).max(5000).optional().default(2000),
      offset: z.coerce.number().int().min(0).optional().default(0),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            cwd: z.string().nullable(),
            total: z.number(),
            events: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session JSONL not found',
    },
  },
})

const TimelineEventSchema = z.object({
  timestamp_ms: z.number(),
  tool_use_id: z.string(),
  tool_name: z.string(),
  duration_ms: z.number().nullable(),
  error: z.string().nullable(),
})

/**
 * The timeline endpoint only needs a handful of subagent fields; .pick() keeps
 * the schema in sync with SubagentSchema while limiting validation cost.
 */
const SubagentSummarySchema = SubagentSchema.pick({
  agent_id: true,
  parent_tool_use_id: true,
  agent_type: true,
  description: true,
  total_tokens: true,
})

const getSessionTimeline = createRoute({
  method: 'get',
  path: '/{id}/timeline',
  tags: ['Sessions'],
  summary:
    'Multi-lane timeline: main thread + agent lanes + skill / error markers',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            session_id: z.string(),
            started_ms: z.number(),
            ended_ms: z.number().nullable(),
            duration_ms: z.number(),
            main_lane: z.array(TimelineEventSchema),
            agent_lanes: z.array(
              z.object({
                tool_use_id: z.string(),
                label: z.string(),
                agent_type: z.string().nullable(),
                agent_id: z.string().nullable(),
                started_ms: z.number(),
                ended_ms: z.number(),
                token_cost: z.number().nullable(),
              }),
            ),
            skill_markers: z.array(
              z.object({
                timestamp_ms: z.number(),
                // null when the upstream ingest didn't capture the skill's
                // input.name (current state for tool_calls rows). UI renders
                // a generic "Skill" rather than a placeholder.
                skill_name: z.string().nullable(),
                tool_use_id: z.string(),
              }),
            ),
            error_markers: z.array(
              z.object({
                timestamp_ms: z.number(),
                tool_name: z.string(),
                message: z.string(),
                tool_use_id: z.string(),
              }),
            ),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session not found',
    },
    422: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session has no usable start timestamp',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Internal error',
    },
  },
})

const postLiveMessage = createRoute({
  method: 'post',
  path: '/live/{sid}/message',
  tags: ['Sessions'],
  summary: 'Inject follow-up text into a running stream-mode session',
  request: {
    params: z.object({ sid: z.string() }),
    body: {
      content: {
        'application/json': { schema: z.object({ text: z.string().min(1) }) },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ ok: z.boolean() }) },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Bad request',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'No running task for session',
    },
  },
})

const postSync = createRoute({
  method: 'post',
  path: '/sync',
  tags: ['Sessions'],
  summary: 'Trigger manual JSONL sync',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ started: z.boolean() }) },
      },
      description: 'OK',
    },
  },
})

/**
 * Body for `POST /sessions/:id`. Issue #155 — dashboard provisions a
 * placeholder row at claude-launch time so the 5 s `/api/sessions/:id`
 * poll stops returning 404 while claude waits for its first message.
 * Only `cwd` is variable; `source` is hardcoded to `'ide'` in the
 * handler because the dashboard is the only provisioner today.
 */
const CreatePlaceholderBodySchema = z.object({
  cwd: z.string().min(1),
})

const createSessionPlaceholder = createRoute({
  method: 'post',
  path: '/{id}',
  tags: ['Sessions'],
  summary: 'Provision a placeholder session row before its JSONL exists',
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: {
        'application/json': { schema: CreatePlaceholderBodySchema },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: SessionSchema } },
      description: 'Placeholder row (or pre-existing row if idempotent)',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid UUID or body',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Insert succeeded but post-insert SELECT failed',
    },
  },
})

const patchSessionTitle = createRoute({
  method: 'patch',
  path: '/{id}/title',
  tags: ['Sessions'],
  summary: 'Set or clear the user-supplied title overlay for a session',
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: { 'application/json': { schema: RenameSessionBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: SessionSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid body or session id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Sessions row failed schema validation',
    },
  },
})

const postSessionTag = createRoute({
  method: 'post',
  path: '/{id}/tags/{tagId}',
  tags: ['Sessions'],
  summary: 'Attach a tag to a session (idempotent)',
  request: {
    params: z.object({ id: z.string(), tagId: z.string() }),
  },
  responses: {
    204: { description: 'Attached (or already attached)' },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Session or tag not found',
    },
  },
})

const deleteSessionTag = createRoute({
  method: 'delete',
  path: '/{id}/tags/{tagId}',
  tags: ['Sessions'],
  summary: 'Detach a tag from a session (idempotent)',
  request: {
    params: z.object({ id: z.string(), tagId: z.string() }),
  },
  responses: {
    204: { description: 'Detached (or never attached)' },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid session id',
    },
  },
})

/**
 * HTTP route group for `/api/sessions` — list / detail / conversation
 * streaming / subagent / lineage endpoints. The largest router in the
 * codebase; mounted AFTER observabilityRouter so its `:id` catch-all
 * doesn't shadow `/sessions/cost-by-outcome` etc.
 */
export function sessionsRouter(
  db: SqliteAdapter,
  dispatcher: Dispatcher,
): OpenAPIHono {
  const listProjects = defineQuery({
    db,
    params: z.object({}),
    result: ProjectRowSchema,
    sql: `SELECT cwd, COUNT(*) AS session_count, MAX(started_at) AS last_active
          FROM sessions
          WHERE cwd IS NOT NULL AND TRIM(cwd) != ''
          GROUP BY cwd
          ORDER BY last_active DESC`,
  })

  const findSessionCwd = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: CwdRowSchema,
    sql: 'SELECT cwd FROM sessions WHERE session_id = $session_id LIMIT 1',
  })

  const findSubagentCwdInSession = defineQuery({
    db,
    params: z.object({
      agent_id: z.string(),
      parent_session_id: z.string(),
    }),
    result: CwdRowSchema,
    sql: 'SELECT cwd FROM subagent_sessions WHERE agent_id = $agent_id AND parent_session_id = $parent_session_id LIMIT 1',
  })

  const findSessionWindow = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionTimelineWindowRowSchema,
    sql: 'SELECT started_at, ended_at FROM sessions WHERE session_id = $session_id LIMIT 1',
  })

  // Issue #180 — recursive descendant scan. `MAX_LINEAGE_DEPTH` is a
  // module-level constant interpolated at setup time; the resulting SQL
  // string is fixed for the lifetime of the prepared statement.
  const findSessionDescendants = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionDescendantRowSchema,
    sql: `WITH RECURSIVE descendants(session_id, depth, first_branch_id) AS (
            SELECT session_id, 1, session_id
            FROM sessions
            WHERE forked_from_session_id = $session_id
            UNION ALL
            SELECT s.session_id, d.depth + 1, d.first_branch_id
            FROM sessions s
            JOIN descendants d ON s.forked_from_session_id = d.session_id
            WHERE d.depth < ${MAX_LINEAGE_DEPTH}
          )
          SELECT session_id, depth, first_branch_id FROM descendants`,
  })

  const findSessionBranches = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionBranchRowSchema,
    sql: `SELECT b.session_id,
                 b.started_at,
                 b.forked_from_message_uuid AS message_uuid,
                 b.title,
                 b.last_event_ts,
                 b.ended_at,
                 o.user_title AS user_title
          FROM sessions b
          LEFT JOIN ops_session_overrides o ON o.session_id = b.session_id
          WHERE b.forked_from_session_id = $session_id
          ORDER BY b.started_at ASC`,
  })

  const findSessionGitBranches = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionGitBranchRowSchema,
    sql: `SELECT git_branch, first_seen_at, last_seen_at, is_last_active
          FROM session_git_branches
          WHERE session_id = $session_id
          ORDER BY is_last_active DESC, last_seen_at DESC`,
  })

  const findRunningTaskForSession = createFindRunningTaskForSession(db)

  // Session detail SELECT joined with the override row so `user_title`
  // arrives alongside the JSONL-sourced `title`. `z.looseObject` lets every
  // other `sessions.*` column flow through unchanged so the downstream
  // `attachTagsToSessions` spread + record parse still see the full row.
  const findSessionDetail = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionDetailRowSchema,
    sql: `SELECT s.*, o.user_title AS user_title
          FROM sessions s
          LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
          WHERE s.session_id = $session_id`,
  })

  const listSessionToolCalls = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: ToolCallRowSchema,
    sql: `SELECT tool_use_id, tool_name, ts, duration_ms, error
          FROM tool_calls WHERE session_id = $session_id ORDER BY ts ASC`,
  })

  // Point-check that a `sessions.session_id` row exists. Used by the
  // session-detail route to decide whether `forked_from.root_exists` should
  // be true (parent JSONL still on disk) or false (cleaned up by the 30-day
  // retention sweep).
  const findSessionExists = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionExistsRowSchema,
    sql: 'SELECT 1 AS exists_row FROM sessions WHERE session_id = $session_id',
  })

  const findSessionPrs = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionPrRowSchema,
    sql: `SELECT pr_repository, pr_number, pr_url, first_seen_at
          FROM session_prs
          WHERE session_id = $session_id
          ORDER BY first_seen_at DESC`,
  })

  // Recursive ancestor scan (issue #180). `MAX_LINEAGE_DEPTH` is a
  // module-level constant interpolated at setup time; the resulting SQL
  // string is fixed for the lifetime of the prepared statement. Same cycle
  // guard as {@link findSessionDescendants} above.
  const countSessionAncestors = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: CountRowSchema,
    sql: `WITH RECURSIVE ancestors(session_id, depth) AS (
            SELECT forked_from_session_id, 1
            FROM sessions
            WHERE session_id = $session_id AND forked_from_session_id IS NOT NULL
            UNION ALL
            SELECT s.forked_from_session_id, a.depth + 1
            FROM sessions s
            JOIN ancestors a ON s.session_id = a.session_id
            WHERE s.forked_from_session_id IS NOT NULL AND a.depth < ${MAX_LINEAGE_DEPTH}
          )
          SELECT COUNT(*) AS n FROM ancestors`,
  })

  const listSubagentsForSession = defineQuery({
    db,
    params: z.object({ parent_session_id: z.string() }),
    result: SubagentRowSchema,
    sql: `SELECT agent_id, parent_tool_use_id, agent_type, description, cwd,
                 started_at, ended_at, duration_ms, event_count,
                 input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
                 total_tokens, effective_tokens
          FROM subagent_sessions
          WHERE parent_session_id = $parent_session_id
          ORDER BY started_at ASC`,
  })

  const listSubagentSummariesForSession = defineQuery({
    db,
    params: z.object({ parent_session_id: z.string() }),
    result: SubagentSummaryRowSchema,
    sql: `SELECT agent_id, parent_tool_use_id, agent_type, description, total_tokens
          FROM subagent_sessions WHERE parent_session_id = $parent_session_id`,
  })

  // Used by the title-patch and tag-attach routes. Returns the explicit
  // session columns plus an EXISTS-derived `has_branches` flag (0/1 from
  // SQLite, coerced to a boolean in the caller before SessionSchema parse).
  const findSessionByIdRow = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: SessionByIdRowSchema,
    sql: `SELECT s.session_id, s.source, s.cwd, s.git_branch, s.model,
                 s.started_at, s.ended_at, s.last_event_ts,
                 s.total_tokens, s.effective_tokens,
                 s.cost_usd, s.error_count, s.stop_reason, s.title,
                 s.forked_from_session_id, s.forked_from_message_uuid,
                 EXISTS(SELECT 1 FROM sessions b WHERE b.forked_from_session_id = s.session_id) AS has_branches,
                 o.user_title AS user_title
          FROM sessions s
          LEFT JOIN ops_session_overrides o ON o.session_id = s.session_id
          WHERE s.session_id = $session_id`,
  })

  const findTagById = defineQuery({
    db,
    params: z.object({ tag_id: z.string() }),
    result: TagIdRowSchema,
    sql: 'SELECT tag_id FROM ops_tags WHERE tag_id = $tag_id',
  })

  // Issue #155 — placeholder provisioning. `ON CONFLICT DO NOTHING` makes
  // the route idempotent: a second POST for the same UUID is a no-op write
  // followed by a normal post-insert read.
  const insertSessionPlaceholder = defineQuery({
    db,
    params: z.object({
      session_id: z.string(),
      cwd: z.string(),
      synced_at: z.iso.datetime(),
    }),
    result: z.object({}),
    sql: `INSERT INTO sessions (
            session_id, source, cwd, synced_at,
            total_tokens, effective_tokens,
            input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
            error_count, rate_limit_hit
          ) VALUES ($session_id, 'ide', $cwd, $synced_at, 0, 0, 0, 0, 0, 0, 0, 0)
          ON CONFLICT(session_id) DO NOTHING`,
  })

  // Issue #113 — clearing the user title deletes the override row rather
  // than storing an explicit NULL, matching the read-side COALESCE.
  const deleteSessionOverride = defineQuery({
    db,
    params: z.object({ session_id: z.string() }),
    result: z.object({}),
    sql: 'DELETE FROM ops_session_overrides WHERE session_id = $session_id',
  })

  const upsertSessionOverride = defineQuery({
    db,
    params: z.object({
      session_id: z.string(),
      user_title: z.string(),
      updated_at: z.iso.datetime(),
    }),
    result: z.object({}),
    sql: `INSERT INTO ops_session_overrides (session_id, user_title, updated_at)
          VALUES ($session_id, $user_title, $updated_at)
          ON CONFLICT(session_id) DO UPDATE SET
            user_title = excluded.user_title,
            updated_at = excluded.updated_at`,
  })

  // Idempotent — the composite PK silently absorbs the duplicate; no need
  // to test-then-insert.
  const attachSessionTag = defineQuery({
    db,
    params: z.object({
      session_id: z.string(),
      tag_id: z.string(),
      created_at: z.iso.datetime(),
    }),
    result: z.object({}),
    sql: `INSERT INTO ops_session_tags (session_id, tag_id, created_at)
          VALUES ($session_id, $tag_id, $created_at)
          ON CONFLICT(session_id, tag_id) DO NOTHING`,
  })

  const detachSessionTag = defineQuery({
    db,
    params: z.object({ session_id: z.string(), tag_id: z.string() }),
    result: z.object({}),
    sql: 'DELETE FROM ops_session_tags WHERE session_id = $session_id AND tag_id = $tag_id',
  })

  const app = new OpenAPIHono()

  app.openapi(getSessions, (context) => {
    const { has_errors, tag, ...rest } = context.req.valid('query')
    const hasErrors = has_errors === 'true'
    const tagSlugs = tag
      ? tag
          .split(',')
          .map((slug) => slug.trim().toLowerCase())
          .filter((slug) => slug.length > 0)
      : undefined
    // listSessions now validates each row through ListSessionRowSchema
    // inside defineQuery — a bad column will throw QueryValidationError
    // here rather than passing through to the SessionSchema parse below.
    // Both layers convert to the same 500 + "sessions row validation
    // failed" response so the contract the route exposes is unchanged.
    let total: number
    let page: number
    let limit: number
    let sessions: z.infer<typeof SessionSchema>[]
    try {
      const sessionsPage = listSessions({ db, ...rest, hasErrors, tagSlugs })
      total = sessionsPage.total
      page = sessionsPage.page
      limit = sessionsPage.limit
      sessions = z.array(SessionSchema).parse(sessionsPage.sessions)
    } catch (err) {
      return context.json(
        {
          error: `sessions row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ total, page, limit, sessions }, 200)
  })

  app.openapi(getLive, (context) => {
    let sessions: z.infer<typeof LiveSessionSchema>[]
    try {
      sessions = z.array(LiveSessionSchema).parse(getLiveSessions(db))
    } catch (err) {
      return context.json(
        {
          error: `live sessions row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ sessions }, 200)
  })

  app.openapi(getLiveState, (context) => {
    const { sid } = context.req.valid('param')
    if (!UUID_RE.test(sid))
      return context.json({ error: 'invalid session id' }, 400)
    const state = getLiveSessionState(db, sid)
    if (!state) return context.json({ error: 'not found' }, 404)
    return context.json({ session_id: sid, ...state }, 200)
  })

  // SSE — not compatible with openapi() handler signature; registered as plain get
  app.get('/live/:sid/stream', (context) => {
    const sid = context.req.param('sid')
    if (!UUID_RE.test(sid))
      return context.json({ error: 'invalid session id' }, 400)
    const connectedAt = Date.now()
    logger.debug({ sessionId: sid }, 'live stream connected')
    return streamSSE(context, async (stream) => {
      const deadline = Date.now() + 5 * 60 * 1000
      let lastUpdatedAt: string | null = null
      while (Date.now() < deadline) {
        const state = getLiveSessionState(db, sid)
        if (state && state.updated_at !== lastUpdatedAt) {
          lastUpdatedAt = state.updated_at
          await stream.writeSSE({ data: JSON.stringify(state) })
        }
        await stream.sleep(2000)
      }
      logger.debug(
        {
          sessionId: sid,
          durationSeconds: Math.round((Date.now() - connectedAt) / 1000),
        },
        'live stream closed',
      )
    })
  })

  // SSE conversation stream — emits new JSONL events as they land. Client passes
  // `?since_index=N` (the count it already has) so we only push deltas. Closes
  // after 5 min of quiet (session is idle) or 30 min total — client can reopen.
  app.get('/:id/conversation/stream', (context) => {
    const id = context.req.param('id')
    const since = Math.max(
      0,
      parseInt(context.req.query('since_index') ?? '0', 10) || 0,
    )

    return streamSSE(context, async (stream) => {
      let lastSent = since
      const startedAt = Date.now()
      const HARD_LIMIT_MS = 30 * 60 * 1000
      const QUIET_LIMIT_MS = 5 * 60 * 1000
      let lastDeliveredAt = Date.now()

      // Tell client we're connected and where we're starting from
      await stream.writeSSE({
        event: 'ready',
        data: JSON.stringify({ since_index: lastSent }),
      })

      while (Date.now() - startedAt < HARD_LIMIT_MS) {
        const sessionChunk = await readSession(db, id, {
          offset: lastSent,
          limit: 500,
        })
        if (!sessionChunk) {
          await stream.writeSSE({ event: 'error', data: 'session not found' })
          break
        }
        if (sessionChunk.events.length > 0) {
          for (const conversationEvent of sessionChunk.events) {
            await stream.writeSSE({
              event: 'event',
              data: JSON.stringify(conversationEvent),
            })
          }
          lastSent += sessionChunk.events.length
          lastDeliveredAt = Date.now()
        } else if (Date.now() - lastDeliveredAt > QUIET_LIMIT_MS) {
          // Session has been silent — close so we don't burn resources on idle tail
          await stream.writeSSE({
            event: 'idle',
            data: 'no new events for 5 minutes',
          })
          break
        }
        await stream.sleep(1000)
      }
      await stream.writeSSE({ event: 'end', data: 'stream-closed' })
    })
  })

  app.openapi(getOutcomes, (context) => {
    const { range } = context.req.valid('query')
    return context.json(getSessionOutcomes(db, range), 200)
  })

  app.openapi(getProjectList, (context) => {
    const projects = listProjects.all({})
    return context.json({ projects }, 200)
  })

  app.openapi(getByProject, (context) => {
    const { range } = context.req.valid('query')
    return context.json(getSessionsByProject(db, range), 200)
  })

  app.openapi(getSessionDetail, (context) => {
    const { id } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    // LEFT JOIN the override here so `user_title` is on the row alongside
    // the JSONL-sourced `title`. Tags are attached by attachTagsToSessions.
    const sessionRaw = findSessionDetail.one({ session_id: id })
    if (!sessionRaw) return context.json({ error: 'not found' }, 404)
    const [withTags] = attachTagsToSessions(db, [sessionRaw])
    const session = z.record(z.string(), z.unknown()).parse(withTags)
    const tools = z
      .array(z.record(z.string(), z.unknown()))
      .parse(listSessionToolCalls.all({ session_id: id }))

    // Fork lineage (issue #175). `forked_from` is the immediate parent
    // pointer; `branches` is every session pointing back to this one. Both
    // shapes are stable Zod schemas in `@helios/core` so the dashboard
    // parses-not-casts. `root_exists` is computed by a correlated point
    // SELECT — cheap because the `sessions` PK is indexed — and tells the
    // dashboard whether to link the parent or show "(no longer available)"
    // when the root row has been cleaned up (30-day JSONL retention).
    const rootExists =
      sessionRaw.forked_from_session_id !== null
        ? findSessionExists.one({
            session_id: sessionRaw.forked_from_session_id,
          }) !== null
        : false
    const forkedFrom: z.infer<typeof SessionForkInfoSchema> | null =
      sessionRaw.forked_from_session_id !== null &&
      sessionRaw.forked_from_message_uuid !== null
        ? {
            session_id: sessionRaw.forked_from_session_id,
            message_uuid: sessionRaw.forked_from_message_uuid,
            root_exists: rootExists,
          }
        : null
    // Recursive descendant CTE (issue #180). One scan over the
    // session forest, capped at MAX_LINEAGE_DEPTH as a cycle guard
    // (Claude Code's CLI never creates cycles, but a corrupt row pair
    // could). `first_branch_id` carries each row's immediate-branch
    // ancestor so nested_count groups cleanly without a second pass.
    const descendantRows = findSessionDescendants.all({ session_id: id })

    // nested_count per immediate branch = descendants at depth >= 2 grouped
    // by their level-1 ancestor.
    const nestedCounts = new Map<string, number>()
    let descendantCount = 0
    let maxDepth = 0
    for (const row of descendantRows) {
      descendantCount++
      if (row.depth > maxDepth) maxDepth = row.depth
      if (row.depth >= 2) {
        nestedCounts.set(
          row.first_branch_id,
          (nestedCounts.get(row.first_branch_id) ?? 0) + 1,
        )
      }
    }

    const branchRows = findSessionBranches.all({ session_id: id })

    const branches = z.array(SessionBranchSchema).parse(
      branchRows.map((row) => ({
        ...row,
        nested_count: nestedCounts.get(row.session_id) ?? 0,
      })),
    )

    // Multi-branch list (issue #178). Sorted last-active first so the
    // primary chip in the UI lands at index 0; explicit `is_last_active`
    // flag lets the renderer distinguish it without comparing strings.
    // SQLite returns the bool as 0/1; coerce at the boundary.
    const gitBranchRows = findSessionGitBranches.all({ session_id: id })
    const gitBranches = z.array(SessionGitBranchSchema).parse(
      gitBranchRows.map((row) => ({
        ...row,
        is_last_active: row.is_last_active === 1,
      })),
    )

    // PR references (issue #179). Sorted by first_seen_at DESC — the order
    // the session actually referenced them. (pr_number is a repo-scoped
    // counter, so it doesn't order reliably across repositories.)
    // State-less — the UI links each `#NNN` to its url.
    const pullRequests = z
      .array(SessionPrSchema)
      .parse(findSessionPrs.all({ session_id: id }))

    // Ancestor recursive CTE (issue #180). Walks `forked_from_session_id`
    // up from this session to the root. Same MAX_LINEAGE_DEPTH cycle
    // guard as the descendant CTE. `descendant_count` + `max_depth`
    // come from the descendant CTE computed above.
    const ancestorRow = countSessionAncestors.one({ session_id: id })

    const lineageSummary = SessionLineageSummarySchema.parse({
      ancestor_count: ancestorRow?.n ?? 0,
      descendant_count: descendantCount,
      max_depth: maxDepth,
    })

    return context.json(
      {
        session,
        tools,
        forked_from: forkedFrom,
        branches,
        git_branches: gitBranches,
        prs: pullRequests,
        lineage_summary: lineageSummary,
      },
      200,
    )
  })

  app.openapi(getSessionSubagents, (context) => {
    const { id } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    let subagents: z.infer<typeof SubagentSchema>[]
    try {
      subagents = z
        .array(SubagentSchema)
        .parse(listSubagentsForSession.all({ parent_session_id: id }))
    } catch (err) {
      return context.json(
        {
          error: `subagent_sessions row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ session_id: id, subagents }, 200)
  })

  app.openapi(getSubagentConversation, async (context) => {
    const { id, agent_id } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    if (!AGENT_ID_RE.test(agent_id))
      return context.json({ error: 'invalid agent id' }, 400)
    const { from, to, limit, offset } = context.req.valid('query')
    // Verify the agent belongs to this session before reading its JSONL.
    // Pull cwd from the same row so we can return it instead of leaking the JSONL filepath.
    const row = findSubagentCwdInSession.one({
      agent_id,
      parent_session_id: id,
    })
    if (!row) return context.json({ error: 'subagent not found' }, 404)
    const subagentEvents = await readSubagent(db, agent_id, {
      from_ms: from ? Date.parse(from) : undefined,
      to_ms: to ? Date.parse(to) : undefined,
      limit,
      offset,
    })
    if (!subagentEvents)
      return context.json({ error: 'subagent not found' }, 404)
    return context.json(
      {
        agent_id,
        parent_session_id: id,
        cwd: row.cwd,
        total: subagentEvents.total,
        events: subagentEvents.events as unknown as Record<string, unknown>[],
      },
      200,
    )
  })

  app.openapi(getSessionConversation, async (context) => {
    const { id } = context.req.valid('param')
    const { from, to, limit, offset } = context.req.valid('query')
    const sessionEvents = await readSession(db, id, {
      from_ms: from ? Date.parse(from) : undefined,
      to_ms: to ? Date.parse(to) : undefined,
      limit,
      offset,
    })
    if (!sessionEvents)
      return context.json({ error: 'session JSONL not found' }, 404)
    const cwdRow = findSessionCwd.one({ session_id: id })
    return context.json(
      {
        session_id: id,
        cwd: cwdRow?.cwd ?? null,
        total: sessionEvents.total,
        events: sessionEvents.events as unknown as Record<string, unknown>[],
      },
      200,
    )
  })

  app.openapi(getSessionTimeline, (context) => {
    const { id } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)

    try {
      const session = findSessionWindow.one({ session_id: id })
      if (!session) return context.json({ error: 'session not found' }, 404)

      // Date.parse returns NaN on null/empty/malformed strings. Refuse to
      // synthesize a bogus zero-anchor; the chart's tToX would otherwise
      // collapse every event to one pixel and fail Zod validation.
      const startedMs = session.started_at
        ? Date.parse(session.started_at)
        : NaN
      if (!Number.isFinite(startedMs)) {
        return context.json(
          { error: 'session has no usable start timestamp' },
          422,
        )
      }
      const endedRaw = session.ended_at ? Date.parse(session.ended_at) : NaN
      const endedMs = Number.isFinite(endedRaw) ? endedRaw : null
      const durationMs = (endedMs ?? Date.now()) - startedMs

      let tools: z.infer<typeof ToolCallSchema>[]
      try {
        tools = z
          .array(ToolCallSchema)
          .parse(listSessionToolCalls.all({ session_id: id }))
      } catch (err) {
        return context.json(
          {
            error: `tool_calls row validation failed: ${errorMessage(err)}`,
          },
          500,
        )
      }

      let subs: z.infer<typeof SubagentSummarySchema>[]
      try {
        subs = z
          .array(SubagentSummarySchema)
          .parse(listSubagentSummariesForSession.all({ parent_session_id: id }))
      } catch (err) {
        return context.json(
          {
            error: `subagent_sessions row validation failed: ${errorMessage(err)}`,
          },
          500,
        )
      }
      const subByToolUse = new Map<
        string,
        z.infer<typeof SubagentSummarySchema>
      >()
      for (const subagent of subs) {
        if (subagent.parent_tool_use_id)
          subByToolUse.set(subagent.parent_tool_use_id, subagent)
      }

      const main_lane: {
        timestamp_ms: number
        tool_use_id: string
        tool_name: string
        duration_ms: number | null
        error: string | null
      }[] = []
      const agent_lanes: {
        tool_use_id: string
        label: string
        agent_type: string | null
        agent_id: string | null
        started_ms: number
        ended_ms: number
        token_cost: number | null
      }[] = []
      const skill_markers: {
        timestamp_ms: number
        skill_name: string | null
        tool_use_id: string
      }[] = []
      const error_markers: {
        timestamp_ms: number
        tool_name: string
        message: string
        tool_use_id: string
      }[] = []

      for (const toolCall of tools) {
        const tsMs = Date.parse(toolCall.ts)
        if (!Number.isFinite(tsMs)) {
          continue
        }
        if (toolCall.tool_name === 'Agent' || toolCall.tool_name === 'Task') {
          const sub = subByToolUse.get(toolCall.tool_use_id)
          const duration = toolCall.duration_ms ?? 0
          agent_lanes.push({
            tool_use_id: toolCall.tool_use_id,
            // When sub is missing the Agent tool ran but its subagent JSONL
            // wasn't synced (regex miss, in-flight ingest, etc). Surface the
            // gap rather than masquerading as a generic "agent".
            label:
              sub?.description ??
              sub?.agent_type ??
              (sub ? 'agent' : 'agent (unsynced)'),
            agent_type: sub?.agent_type ?? null,
            agent_id: sub?.agent_id ?? null,
            started_ms: tsMs,
            ended_ms: tsMs + duration,
            token_cost: sub?.total_tokens ?? null,
          })
        } else if (toolCall.tool_name === 'Skill') {
          // tool_calls doesn't persist tool_input, so the actual skill name
          // (e.g. "update-config") isn't recoverable here. Returning null is
          // honest; surfacing the real name needs an ingest-side change.
          skill_markers.push({
            timestamp_ms: tsMs,
            skill_name: null,
            tool_use_id: toolCall.tool_use_id,
          })
        } else {
          main_lane.push({
            timestamp_ms: tsMs,
            tool_use_id: toolCall.tool_use_id,
            tool_name: toolCall.tool_name,
            duration_ms: toolCall.duration_ms,
            error: toolCall.error,
          })
        }
        if (toolCall.error) {
          error_markers.push({
            timestamp_ms: tsMs,
            tool_name: toolCall.tool_name,
            message: toolCall.error,
            tool_use_id: toolCall.tool_use_id,
          })
        }
      }

      return context.json(
        {
          session_id: id,
          started_ms: startedMs,
          ended_ms: endedMs,
          duration_ms: durationMs,
          main_lane,
          agent_lanes,
          skill_markers,
          error_markers,
        },
        200,
      )
    } catch (_err) {
      return context.json({ error: 'internal error building timeline' }, 500)
    }
  })

  app.openapi(postLiveMessage, (context) => {
    const { sid } = context.req.valid('param')
    if (!UUID_RE.test(sid))
      return context.json({ error: 'invalid session id' }, 400)
    const { text } = context.req.valid('json')
    const task = findRunningTaskForSession.one({ session_id: sid })
    if (!task)
      return context.json({ error: 'no running task for this session' }, 404)
    const ok = dispatcher.injectMessage(task.task_id, text)
    return context.json({ ok }, 200)
  })

  app.openapi(postSync, (context) => {
    try {
      syncSessions(db)
    } catch (_e) {
      // background sync — swallow per the existing fire-and-forget contract
    }
    return context.json({ started: true }, 200)
  })

  // ── Rename + tag attachment (issue #113) ────────────────────────────────
  //
  // Renames live in `ops_session_overrides`, parallel to `sessions`, so the
  // JSONL-sync UPSERT in `sync_sessions.ts` can never clobber a user title.
  // Tag attachment uses the `ops_session_tags` N:N bridge. All three handlers
  // 404 when the session doesn't exist so callers can't seed orphan rows.

  const findSessionById = (
    id: string,
  ):
    | (Omit<z.infer<typeof SessionByIdRowSchema>, 'has_branches'> & {
        has_branches: boolean
      })
    | undefined => {
    const raw = findSessionByIdRow.one({ session_id: id })
    if (!raw) return undefined
    // SQLite returns the EXISTS column as 0/1; SessionSchema expects a real
    // boolean. Coerce here so the routes that parse through SessionSchema
    // don't have to. Issue #175.
    return { ...raw, has_branches: raw.has_branches === 1 }
  }

  // Issue #155 — placeholder provisioning so the dashboard's 5 s
  // `/api/sessions/:id` poll has something to render between
  // `claude --session-id` launch and the first user message that creates
  // the JSONL. `ON CONFLICT DO NOTHING` plus the post-insert SELECT make
  // the route idempotent: a second POST for the same UUID is a no-op
  // write followed by a normal read.
  app.openapi(createSessionPlaceholder, (context) => {
    const { id } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    const { cwd } = context.req.valid('json')

    const syncedAt = nowIso()
    execWrite(db, () => {
      insertSessionPlaceholder.run({
        session_id: id,
        cwd,
        synced_at: syncedAt,
      })
    })

    const row = findSessionById(id)
    if (!row)
      return context.json({ error: 'insert succeeded but row missing' }, 500)
    const [withTags] = attachTagsToSessions(db, [row])
    try {
      return context.json(SessionSchema.parse(withTags), 200)
    } catch (err) {
      // Short tagged error to clients; full detail to the structured log so
      // an operator can find the schema mismatch without it leaking through
      // the HTTP response.
      logger.warn(
        {
          sessionId: id,
          error: errorMessage(err),
        },
        'placeholder schema validation failed',
      )
      return context.json({ error: 'placeholder validation failed' }, 500)
    }
  })

  app.openapi(patchSessionTitle, (context) => {
    const { id } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    const { user_title } = context.req.valid('json')
    if (!findSessionById(id)) return context.json({ error: 'not found' }, 404)

    const updatedAt = nowIso()
    execWrite(db, () => {
      if (user_title === null) {
        deleteSessionOverride.run({ session_id: id })
      } else {
        upsertSessionOverride.run({
          session_id: id,
          user_title,
          updated_at: updatedAt,
        })
      }
    })

    const refreshed = findSessionById(id)
    if (!refreshed) return context.json({ error: 'not found' }, 404)
    const [withTags] = attachTagsToSessions(db, [refreshed])
    try {
      return context.json(SessionSchema.parse(withTags), 200)
    } catch (err) {
      return context.json(
        {
          error: `sessions row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
  })

  app.openapi(postSessionTag, (context) => {
    const { id, tagId } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    if (!findSessionById(id))
      return context.json({ error: 'session not found' }, 404)
    const tagExists = findTagById.one({ tag_id: tagId })
    if (!tagExists) return context.json({ error: 'tag not found' }, 404)

    const createdAt = nowIso()
    execWrite(db, () => {
      attachSessionTag.run({
        session_id: id,
        tag_id: tagId,
        created_at: createdAt,
      })
    })
    return context.body(null, 204)
  })

  app.openapi(deleteSessionTag, (context) => {
    const { id, tagId } = context.req.valid('param')
    if (!UUID_RE.test(id))
      return context.json({ error: 'invalid session id' }, 400)
    // Detach is idempotent (deleting a non-existent row is a no-op) so we
    // don't bother validating the session/tag exists — the client wants
    // the attachment gone either way.
    execWrite(db, () => {
      detachSessionTag.run({ session_id: id, tag_id: tagId })
    })
    return context.body(null, 204)
  })

  return app
}
