import type {
  LiveSession,
  McpServer,
  McpTool,
  Session,
  Skill,
} from '@helios/core'
import {
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  EditMissesResponseSchema,
  TokensSummaryResponseSchema,
} from '@helios/core'
import type { ZodType } from 'zod'
import {
  ClaudeStatusSchema,
  EditDecisionsResponseSchema,
  HookActivityResponseSchema,
  PressureDataSchema,
  ProductivityResponseSchema,
  TerminalAuthModeSchema,
  TerminalProjectsListSchema,
} from './schemas'
import type {
  AccountsResponse,
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  ClaudeAccount,
  ClaudeStatus,
  ClaudeSettings,
  ClaudeSettingsBackup,
  ClaudeSettingsHookCommand,
  ClaudeSettingsHookRule,
  ClaudeSettingsMcpServer,
  ClaudeSettingsSshConfig,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  CurrentIdentity,
  DecisionLatencyResponse,
  DiaryBlock,
  DiaryEntry,
  DiaryEntrySummary,
  DiaryLinkTier,
  DiarySessionLink,
  EditDecisionsResponse,
  EditMissesResponse,
  HealthResponse,
  HookActivityResponse,
  ImportAccountBody,
  LoggingConfig,
  OtelEvent,
  OutcomeDay,
  PressureData,
  ProductivityResponse,
  ProductivityTotals,
  ProjectCacheResponse,
  ProjectDetail,
  ProjectListResponse,
  ProjectMemoryAudit,
  ProjectMemoryDetail,
  ProjectMemoryListResponse,
  ProjectModelsResponse,
  ProjectSessionsResponse,
  ProjectSubagentsResponse,
  ProjectTimelineResponse,
  ProjectTokenTrendResponse,
  ProjectToolErrorsResponse,
  ProjectToolsResponse,
  SessionEvent,
  SessionsResponse,
  SessionTimeline,
  SessionSignalsResponse,
  SignalLabel,
  SignalLabelJudgment,
  TriageResponse,
  Subagent,
  Summary,
  SystemHealth,
  Tag,
  TerminalAuthMode,
  TerminalConfig,
  TerminalProjectsList,
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectResponse,
  TokensByProjectRow,
  TokensByToolResponse,
  TokensByToolRow,
  TokensCacheLeverageResponse,
  TokensPromptDistributionResponse,
  TokensQuery,
  TokensSessionRow,
  TokensSessionsResponse,
  TokensSort,
  TokensSummaryResponse,
  TokensTimelinePoint,
  TokensTimelineResponse,
  TokenUsageDay,
  TokenUsageResponse,
  ToolLatency,
  ToolSequencesResponse,
  TotpSession,
  UsageLimits,
  WindowQuery,
} from './schemas'

export type {
  AccountsResponse,
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  ClaudeAccount,
  ClaudeStatus,
  ClaudeSettings,
  ClaudeSettingsBackup,
  ClaudeSettingsHookCommand,
  ClaudeSettingsHookRule,
  ClaudeSettingsMcpServer,
  ClaudeSettingsSshConfig,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  CurrentIdentity,
  DecisionLatencyResponse,
  DiaryBlock,
  DiaryEntry,
  DiaryEntrySummary,
  DiaryLinkTier,
  DiarySessionLink,
  EditMissesResponse,
  HealthResponse,
  ImportAccountBody,
  LiveSession,
  LoggingConfig,
  McpServer,
  McpTool,
  OtelEvent,
  OutcomeDay,
  ProductivityTotals,
  ProjectCacheResponse,
  ProjectDetail,
  ProjectListResponse,
  ProjectMemoryAudit,
  ProjectMemoryDetail,
  ProjectMemoryListResponse,
  ProjectModelsResponse,
  ProjectSessionsResponse,
  ProjectSubagentsResponse,
  ProjectTimelineResponse,
  ProjectTokenTrendResponse,
  ProjectToolErrorsResponse,
  ProjectToolsResponse,
  Session,
  SessionEvent,
  SessionsResponse,
  SessionTimeline,
  SessionSignalsResponse,
  SignalLabel,
  SignalLabelJudgment,
  TriageResponse,
  Skill,
  Subagent,
  Summary,
  SystemHealth,
  Tag,
  TerminalAuthMode,
  TerminalConfig,
  TerminalProjectsList,
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectResponse,
  TokensByProjectRow,
  TokensByToolResponse,
  TokensByToolRow,
  TokensCacheLeverageResponse,
  TokensPromptDistributionResponse,
  TokensQuery,
  TokensSessionRow,
  TokensSessionsResponse,
  TokensSort,
  TokensSummaryResponse,
  TokensTimelinePoint,
  TokensTimelineResponse,
  TokenUsageDay,
  TokenUsageResponse,
  ToolLatency,
  ToolSequencesResponse,
  TotpSession,
  UsageLimits,
  WindowQuery,
}

const BASE = ''

async function apiFetch<T>(
  path: string,
  opts?: { init?: RequestInit; schema?: ZodType<T> },
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, opts?.init)
  if (!res.ok) {
    // Prefer the server's structured `{error: "..."}` JSON when present —
    // matches the shape every route in this codebase uses for errors. Fall
    // back to plain text (HTML error pages, raw exceptions) so we never
    // throw a bare status without context.
    let msg = `${res.status} ${res.url}`
    const body = await res.text().catch(() => '')
    if (body) {
      try {
        const parsed = JSON.parse(body) as { error?: string }
        if (parsed.error) msg = parsed.error
        else msg = `${msg} — ${body.slice(0, 200)}`
      } catch {
        msg = `${msg} — ${body.slice(0, 200)}`
      }
    }
    throw new Error(msg)
  }
  // 204 No Content has no body — return null so callers that opted in to
  // `<null>` get the expected value without `res.json()` throwing.
  if (res.status === 204) {
    return null as T
  }
  const data = (await res.json()) as T
  if (opts?.schema !== undefined) {
    const result = opts.schema.safeParse(data)
    if (!result.success) {
      throw new Error(
        `Response schema mismatch at ${path}: ${result.error.message}`,
      )
    }
    return result.data
  }
  return data
}

// Serialize a TokensQuery to a URL search string. `cwd` is included by default
// when present and truthy; `omitCwd: true` strips it for endpoints (notably
// /by-project) that intentionally ignore the cwd filter — keeps the URL
// honest by not carrying parameters the server discards.
function tokensQs(q: TokensQuery, opts: { omitCwd?: boolean } = {}): string {
  const sp = new URLSearchParams()
  if ('range' in q) sp.set('range', q.range)
  else {
    sp.set('from', q.from)
    sp.set('to', q.to)
  }
  if (q.cwd && !opts.omitCwd) sp.set('cwd', q.cwd)
  return sp.toString()
}

// ---- Fetchers ----
export const api = {
  health: () => apiFetch<HealthResponse>('/api/health'),
  claudeStatus: () =>
    apiFetch<ClaudeStatus>('/api/status/claude', {
      schema: ClaudeStatusSchema,
    }),
  systemHealth: () => apiFetch<SystemHealth>('/api/system/health'),
  systemState: () => apiFetch<Record<string, string>>('/api/system/state'),
  summary: () => apiFetch<Summary>('/api/summary'),
  attention: () =>
    apiFetch<{ issues: AttentionIssue[]; all_clear: boolean }>(
      '/api/attention',
    ),

  sessions: (params?: Record<string, string>) =>
    apiFetch<SessionsResponse>(`/api/sessions?${new URLSearchParams(params)}`),
  triageSessions: (params?: Record<string, string>) =>
    apiFetch<TriageResponse>(
      `/api/triage/sessions?${new URLSearchParams(params)}`,
    ),
  sessionSignals: (sessionId: string) =>
    apiFetch<SessionSignalsResponse>(
      `/api/triage/sessions/${sessionId}/signals`,
    ),
  judgeSignalFire: (
    sessionId: string,
    body: {
      signal_kind: string
      anchor_uuid: string
      judgment: SignalLabelJudgment
      notes?: string | null
    },
  ) =>
    apiFetch<SignalLabel>(`/api/triage/sessions/${sessionId}/signals/judge`, {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  unjudgeSignalFire: (
    sessionId: string,
    body: { signal_kind: string; anchor_uuid: string },
  ) =>
    apiFetch<null>(`/api/triage/sessions/${sessionId}/signals/judge`, {
      init: {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  sessionDetails: (id: string) => apiFetch(`/api/sessions/${id}`),

  // Issue #155 — provision a placeholder row at claude-launch time so the
  // 5 s `/api/sessions/:id` poll stops returning 404 between `claude
  // --session-id` and the first user message that creates the JSONL.
  // Idempotent server-side, so safe to fire-and-forget from the dashboard.
  createSession: (opts: { id: string; cwd: string }) =>
    apiFetch<Session>(`/api/sessions/${opts.id}`, {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: opts.cwd }),
      },
    }),

  // Session rename + tag bridge (issue #113 Phase 2).
  renameSession: (id: string, userTitle: string | null) =>
    apiFetch<Session>(`/api/sessions/${id}/title`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_title: userTitle }),
      },
    }),
  attachTag: (sessionId: string, tagId: string) =>
    apiFetch<null>(`/api/sessions/${sessionId}/tags/${tagId}`, {
      init: { method: 'POST' },
    }),
  detachTag: (sessionId: string, tagId: string) =>
    apiFetch<null>(`/api/sessions/${sessionId}/tags/${tagId}`, {
      init: { method: 'DELETE' },
    }),

  // Tag CRUD (issue #113 Phase 2). createTag is idempotent — POST with a
  // duplicate slug returns the existing tag rather than erroring, so callers
  // (e.g. the "quick tag" command-palette flow) don't need to check first.
  tags: () => apiFetch<{ tags: Tag[] }>('/api/tags'),
  createTag: (name: string) =>
    apiFetch<Tag>('/api/tags', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      },
    }),
  patchTag: (id: string, name: string) =>
    apiFetch<Tag>(`/api/tags/${id}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      },
    }),
  deleteTag: (id: string) =>
    apiFetch<{ ok: true }>(`/api/tags/${id}`, {
      init: { method: 'DELETE' },
    }),

  sessionConversation: (
    id: string,
    params?: { from?: string; to?: string; limit?: number; offset?: number },
  ) => {
    const q = new URLSearchParams()
    if (params?.from) q.set('from', params.from)
    if (params?.to) q.set('to', params.to)
    if (params?.limit != null) q.set('limit', String(params.limit))
    if (params?.offset != null) q.set('offset', String(params.offset))
    const qs = q.toString()
    return apiFetch<{
      session_id: string
      cwd: string | null
      total: number
      events: SessionEvent[]
    }>(`/api/sessions/${id}/conversation${qs ? `?${qs}` : ''}`)
  },
  sessionTimeline: (id: string) =>
    apiFetch<SessionTimeline>(`/api/sessions/${id}/timeline`),
  sessionSubagents: (id: string) =>
    apiFetch<{ session_id: string; subagents: Subagent[] }>(
      `/api/sessions/${id}/subagents`,
    ),
  subagentConversation: (
    parentId: string,
    agentId: string,
    params?: { from?: string; to?: string; limit?: number; offset?: number },
  ) => {
    const q = new URLSearchParams()
    if (params?.from) q.set('from', params.from)
    if (params?.to) q.set('to', params.to)
    if (params?.limit != null) q.set('limit', String(params.limit))
    if (params?.offset != null) q.set('offset', String(params.offset))
    const qs = q.toString()
    return apiFetch<{
      agent_id: string
      parent_session_id: string
      cwd: string | null
      total: number
      events: SessionEvent[]
    }>(
      `/api/sessions/${parentId}/subagents/${agentId}/conversation${qs ? `?${qs}` : ''}`,
    )
  },
  liveSessions: () =>
    apiFetch<{ sessions: LiveSession[] }>('/api/sessions/live'),
  liveSessionState: (sid: string) =>
    apiFetch(`/api/sessions/live/${sid}/state`),
  sessionOutcomes: (range: string) =>
    apiFetch<{ daily: OutcomeDay[] }>(`/api/sessions/outcomes?range=${range}`),
  sessionsByProject: (range: string) =>
    apiFetch<{ projects: unknown[] }>(
      `/api/sessions/by-project?range=${range}`,
    ),

  tokenUsage: (range: string) =>
    apiFetch<TokenUsageResponse>(`/api/usage/tokens?range=${range}`),
  cacheEfficiency: (range: string) =>
    apiFetch<CacheResponse>(`/api/usage/cache?range=${range}`, {
      schema: CacheResponseSchema,
    }),
  toolLatency: (q: TokensQuery) => {
    const range = 'range' in q ? q.range : '7d'
    const sp = new URLSearchParams({ range })
    if (q.cwd) sp.set('cwd', q.cwd)
    return apiFetch<{ tools: ToolLatency[] }>(`/api/tools/latency?${sp}`)
  },
  hookActivity: (range: string) =>
    apiFetch<HookActivityResponse>(`/api/hooks/activity?range=${range}`, {
      schema: HookActivityResponseSchema,
    }),
  agentFanout: (range: string) =>
    apiFetch(`/api/tools/agent-fanout?range=${range}`),
  editDecisions: (range: string) =>
    apiFetch<EditDecisionsResponse>(
      `/api/tools/edit-decisions?range=${range}`,
      {
        schema: EditDecisionsResponseSchema,
      },
    ),
  productivity: (range: string) =>
    apiFetch<ProductivityResponse>(
      `/api/activity/productivity?range=${range}`,
      {
        schema: ProductivityResponseSchema,
      },
    ),
  pressure: () =>
    apiFetch<PressureData>(`/api/system/pressure`, {
      schema: PressureDataSchema,
    }),

  mcp: (range = '7d') =>
    apiFetch<{ servers: McpServer[] }>(`/api/mcp?range=${range}`),
  mcpTools: (server: string, range = '7d') =>
    apiFetch<{ server: string; tools: McpTool[] }>(
      `/api/mcp/${encodeURIComponent(server)}/tools?range=${range}`,
    ),

  skills: (params?: Record<string, string>) =>
    apiFetch<{ skills: Skill[] }>(`/api/skills?${new URLSearchParams(params)}`),
  syncSkills: () => apiFetch('/api/skills/sync', { init: { method: 'POST' } }),
  updateSkillAutonomy: (name: string, level: string) =>
    apiFetch(`/api/skills/${encodeURIComponent(name)}/autonomy`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autonomy_level: level }),
      },
    }),

  toolSequences: (range: string) =>
    apiFetch<ToolSequencesResponse>(`/api/tools/sequences?range=${range}`),
  cacheRegression: () =>
    apiFetch<CacheRegressionResponse>('/api/usage/cache/regression', {
      schema: CacheRegressionResponseSchema,
    }),
  costByOutcome: (range: string) =>
    apiFetch<CostByOutcomeResponse>(
      `/api/sessions/cost-by-outcome?range=${range}`,
    ),
  decisionLatency: (range: string) =>
    apiFetch<DecisionLatencyResponse>(`/api/decisions/latency?range=${range}`),
  compactionCliff: (range: string) =>
    apiFetch<CompactionCliffResponse>(
      `/api/sessions/compaction-cliff?range=${range}`,
    ),
  editMisses: (range: string) =>
    apiFetch<EditMissesResponse>(`/api/tools/edit-misses?range=${range}`, {
      schema: EditMissesResponseSchema,
    }),

  tokensTimeline: (q: TokensQuery) =>
    apiFetch<TokensTimelineResponse>(`/api/tokens/timeline?${tokensQs(q)}`),
  tokensSummary: (q: TokensQuery) =>
    apiFetch<TokensSummaryResponse>(`/api/tokens/summary?${tokensQs(q)}`, {
      schema: TokensSummaryResponseSchema,
    }),
  tokensSessions: (
    q: TokensQuery,
    opts?: { limit?: number; offset?: number; sort?: TokensSort },
  ) => {
    const sp = new URLSearchParams(tokensQs(q))
    if (opts?.limit != null) sp.set('limit', String(opts.limit))
    if (opts?.offset != null) sp.set('offset', String(opts.offset))
    if (opts?.sort) sp.set('sort', opts.sort)
    return apiFetch<TokensSessionsResponse>(
      `/api/tokens/sessions?${sp.toString()}`,
    )
  },
  tokensCacheLeverage: (q: TokensQuery) =>
    apiFetch<TokensCacheLeverageResponse>(
      `/api/tokens/cache-leverage?${tokensQs(q)}`,
    ),
  tokensByModel: (q: TokensQuery) =>
    apiFetch<TokensByModelResponse>(`/api/tokens/by-model?${tokensQs(q)}`),
  tokensByTool: (q: TokensQuery) =>
    apiFetch<TokensByToolResponse>(`/api/tokens/by-tool?${tokensQs(q)}`),
  tokensByProject: (q: TokensQuery) =>
    apiFetch<TokensByProjectResponse>(
      `/api/tokens/by-project?${tokensQs(q, { omitCwd: true })}`,
    ),
  tokensPromptDistribution: (q: TokensQuery) =>
    apiFetch<TokensPromptDistributionResponse>(
      `/api/tokens/prompt-distribution?${tokensQs(q)}`,
    ),

  sync: () => apiFetch('/api/sync', { init: { method: 'POST' } }),

  currentIdentity: () =>
    apiFetch<CurrentIdentity>('/api/accounts/current-identity'),
  usageLimits: () => apiFetch<UsageLimits>('/api/accounts/usage-limits'),
  accounts: () => apiFetch<AccountsResponse>('/api/accounts'),
  accountsVersion: () => apiFetch<{ version: number }>('/api/accounts/version'),
  switchAccount: (id: string) =>
    apiFetch<{ ok: boolean; switched_to: string }>(
      `/api/accounts/${id}/switch`,
      {
        init: { method: 'POST' },
      },
    ),
  importAccount: (body: ImportAccountBody) =>
    apiFetch<{ ok: boolean; id: string }>('/api/accounts/import', {
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  patchAccount: (
    id: string,
    fields: { identifier: string; username: string; description: string },
  ) =>
    apiFetch<ClaudeAccount>(`/api/accounts/${id}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      },
    }),
  deleteAccount: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/accounts/${id}`, {
      init: { method: 'DELETE' },
    }),

  terminalConfig: () => apiFetch<TerminalConfig>('/api/config/terminal'),
  terminalAuthMode: () =>
    apiFetch<TerminalAuthMode>('/api/terminal/config', {
      schema: TerminalAuthModeSchema,
    }),
  terminalProjectsList: () =>
    apiFetch<TerminalProjectsList>('/api/sessions/projects/list', {
      schema: TerminalProjectsListSchema,
    }),
  saveTerminalConfig: (config: Partial<TerminalConfig>) =>
    apiFetch<{ ok: boolean }>('/api/config/terminal', {
      init: {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(config),
      },
    }),
  loggingConfig: () => apiFetch<LoggingConfig>('/api/config/logging'),
  saveLoggingConfig: (config: Partial<LoggingConfig>) =>
    apiFetch<{ ok: boolean }>('/api/config/logging', {
      init: {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(config),
      },
    }),
  verifyTotp: (code: string) =>
    apiFetch<TotpSession>('/api/terminal/totp/verify', {
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      },
    }),
  totpSetup: () =>
    apiFetch<{ secret: string; uri: string }>('/api/terminal/totp/setup', {
      init: { method: 'POST' },
    }),
  totpConfirm: (secret: string, code: string) =>
    apiFetch<{ ok: boolean }>('/api/terminal/totp/confirm', {
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret, code }),
      },
    }),
  totpDisable: () =>
    apiFetch<{ ok: boolean }>('/api/terminal/totp/disable', {
      init: { method: 'POST' },
    }),

  // Phase 2 — Tasks
  tasks: (params?: Record<string, string>) =>
    apiFetch<{ total: number; tasks: unknown[] }>(
      `/api/tasks?${new URLSearchParams(params)}`,
    ),
  task: (id: string) =>
    apiFetch<{ task: unknown; tools: unknown[] }>(`/api/tasks/${id}`),
  createTask: (body: {
    title?: string
    prompt: string
    cwd?: string
    model?: string
    priority?: 'high' | 'medium' | 'low'
    quadrant?: string
    requires_approval?: boolean
    risk_level?: 'low' | 'medium' | 'high'
    dry_run?: boolean
    execution_mode?: 'stream' | 'classic'
    assigned_skill?: string
  }) =>
    apiFetch('/api/tasks', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  cancelTask: (id: string) =>
    apiFetch(`/api/tasks/${id}/cancel`, { init: { method: 'PATCH' } }),
  approveTask: (id: string) =>
    apiFetch(`/api/tasks/${id}/approve`, { init: { method: 'POST' } }),
  rerunTask: (id: string) =>
    apiFetch(`/api/tasks/${id}/rerun`, { init: { method: 'POST' } }),
  deleteTask: (id: string) =>
    apiFetch(`/api/tasks/${id}`, { init: { method: 'DELETE' } }),

  // Phase 2 — Schedules
  schedules: () => apiFetch<{ schedules: unknown[] }>('/api/schedules'),
  createSchedule: (body: {
    title: string
    cron: string
    prompt: string
    cwd?: string
    model?: string
  }) =>
    apiFetch('/api/schedules', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  updateSchedule: (id: string, body: Record<string, unknown>) =>
    apiFetch(`/api/schedules/${id}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  deleteSchedule: (id: string) =>
    apiFetch(`/api/schedules/${id}`, { init: { method: 'DELETE' } }),

  // Phase 2 — Decisions
  decisions: (status?: string) =>
    apiFetch<{ decisions: unknown[] }>(
      `/api/decisions${status ? `?status=${status}` : ''}`,
    ),
  answerDecision: (id: string, answer: string) =>
    apiFetch(`/api/decisions/${id}/answer`, {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      },
    }),
  dismissDecision: (id: string) =>
    apiFetch(`/api/decisions/${id}/dismiss`, { init: { method: 'POST' } }),

  // Phase 2 — Inbox
  inbox: (unreadOnly?: boolean) =>
    apiFetch<{ messages: unknown[]; unread_count: number }>(
      `/api/inbox${unreadOnly ? '?unread=true' : ''}`,
    ),
  markInboxRead: (id: string) =>
    apiFetch(`/api/inbox/${id}/read`, { init: { method: 'POST' } }),
  deleteInboxMessage: (id: string) =>
    apiFetch(`/api/inbox/${id}`, { init: { method: 'DELETE' } }),

  // Diary — user-authored notes at ~/.claude/diary/YYYY-MM-DD.md
  diaryEntries: () =>
    apiFetch<{ entries: DiaryEntrySummary[] }>('/api/diary/entries'),
  diaryEntry: (date: string) =>
    apiFetch<DiaryEntry>(`/api/diary/entries/${date}`),
  diaryAppend: (text: string) =>
    apiFetch<{ date: string; time: string; size_bytes: number }>(
      '/api/diary/append',
      {
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        },
      },
    ),
  diaryOpenInEditor: (date: string) =>
    apiFetch<{ ok: boolean; launcher: string }>('/api/diary/open-in-editor', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date }),
      },
    }),

  // Claude settings
  ccSettings: () =>
    apiFetch<{ settings: ClaudeSettings; parseError?: boolean }>(
      '/api/cc-settings',
    ),
  saveCcSettings: (settings: ClaudeSettings) =>
    apiFetch<{ ok: boolean }>('/api/cc-settings', {
      init: {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      },
    }),
  ccSettingsBackups: () =>
    apiFetch<{ backups: ClaudeSettingsBackup[] }>('/api/cc-settings/backups'),
  restoreCcSettingsBackup: (filename: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/cc-settings/backups/${encodeURIComponent(filename)}/restore`,
      { init: { method: 'POST' } },
    ),
  deleteCcSettingsBackup: (filename: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/cc-settings/backups/${encodeURIComponent(filename)}`,
      { init: { method: 'DELETE' } },
    ),

  // Phase 2 — Emergency stop
  emergencyStop: (taskId?: string) =>
    apiFetch('/api/system/emergency-stop', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(taskId ? { task_id: taskId } : {}),
      },
    }),
  emergencyStopStatus: () =>
    apiFetch<{ running: number; queued: number }>(
      '/api/system/emergency-stop/status',
    ),

  // Projects
  projects: (range = '7d', sort = 'recent') =>
    apiFetch<ProjectListResponse>(`/api/projects?range=${range}&sort=${sort}`),
  projectDetail: (hash: string, range = '7d') =>
    apiFetch<ProjectDetail>(`/api/projects/${hash}?range=${range}`),
  projectTimeline: (hash: string, range = '7d') =>
    apiFetch<ProjectTimelineResponse>(
      `/api/projects/${hash}/timeline?range=${range}`,
    ),
  projectTools: (hash: string, range = '7d') =>
    apiFetch<ProjectToolsResponse>(
      `/api/projects/${hash}/tools?range=${range}`,
    ),
  projectModels: (hash: string, range = '7d') =>
    apiFetch<ProjectModelsResponse>(
      `/api/projects/${hash}/models?range=${range}`,
    ),
  projectCache: (hash: string, range = '7d') =>
    apiFetch<ProjectCacheResponse>(
      `/api/projects/${hash}/cache?range=${range}`,
    ),
  projectSessions: (hash: string, page = 1, range = '7d') =>
    apiFetch<ProjectSessionsResponse>(
      `/api/projects/${hash}/sessions?page=${page}&range=${range}`,
    ),
  projectTokenTrend: (hash: string, range = '7d') =>
    apiFetch<ProjectTokenTrendResponse>(
      `/api/projects/${hash}/token-trend?range=${range}`,
    ),
  projectToolErrors: (hash: string, range = '7d') =>
    apiFetch<ProjectToolErrorsResponse>(
      `/api/projects/${hash}/tool-errors?range=${range}`,
    ),
  projectSubagents: (hash: string, range = '7d') =>
    apiFetch<ProjectSubagentsResponse>(
      `/api/projects/${hash}/subagents?range=${range}`,
    ),
  projectMemoryList: (hash: string) =>
    apiFetch<ProjectMemoryListResponse>(`/api/projects/${hash}/memory`),
  projectMemoryDetail: (hash: string, filename: string) =>
    apiFetch<ProjectMemoryDetail>(`/api/projects/${hash}/memory/${filename}`),
  projectMemoryCreate: (
    hash: string,
    body: { name: string; description: string; type: string; body: string },
  ) =>
    apiFetch<{ filename: string; ok: boolean }>(
      `/api/projects/${hash}/memory`,
      {
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      },
    ),
  projectMemoryUpdate: (
    hash: string,
    filename: string,
    patch: {
      name?: string
      description?: string
      type?: string
      body?: string
    },
  ) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${hash}/memory/${filename}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
    }),
  projectMemoryDelete: (hash: string, filename: string) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${hash}/memory/${filename}`, {
      init: { method: 'DELETE' },
    }),
  projectMemoryDisable: (hash: string, filename: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/projects/${hash}/memory/${filename}/disable`,
      { init: { method: 'POST' } },
    ),
  projectMemoryEnable: (hash: string, filename: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/projects/${hash}/memory/${filename}/enable`,
      { init: { method: 'POST' } },
    ),
  projectMemoryAudit: (hash: string) =>
    apiFetch<ProjectMemoryAudit>(`/api/projects/${hash}/memory/audit`),
  projectMemoryAuditFix: (hash: string) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${hash}/memory/audit/fix`, {
      init: { method: 'POST' },
    }),
}
