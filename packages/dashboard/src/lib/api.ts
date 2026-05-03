import type {
  LiveSession,
  McpServer,
  McpTool,
  Session,
  Skill,
} from '@helios/core'
import type {
  AccountsResponse,
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  ClaudeAccount,
  ClaudeSettings,
  ClaudeSettingsBackup,
  ClaudeSettingsHookCommand,
  ClaudeSettingsHookRule,
  ClaudeSettingsMcpServer,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  DecisionLatencyResponse,
  DiaryBlock,
  DiaryEntry,
  DiaryEntrySummary,
  DiaryLinkTier,
  DiarySessionLink,
  EditMissesResponse,
  HealthResponse,
  OtelEvent,
  OutcomeDay,
  ProductivityTotals,
  SessionEvent,
  SessionsResponse,
  SessionTimeline,
  Subagent,
  Summary,
  SystemHealth,
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectResponse,
  TokensByProjectRow,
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
  WindowQuery,
} from './schemas'

export type {
  AccountsResponse,
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  ClaudeAccount,
  ClaudeSettings,
  ClaudeSettingsBackup,
  ClaudeSettingsHookCommand,
  ClaudeSettingsHookRule,
  ClaudeSettingsMcpServer,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  DecisionLatencyResponse,
  DiaryBlock,
  DiaryEntry,
  DiaryEntrySummary,
  DiaryLinkTier,
  DiarySessionLink,
  EditMissesResponse,
  HealthResponse,
  LiveSession,
  McpServer,
  McpTool,
  OtelEvent,
  OutcomeDay,
  ProductivityTotals,
  Session,
  SessionEvent,
  SessionsResponse,
  SessionTimeline,
  Skill,
  Subagent,
  Summary,
  SystemHealth,
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectResponse,
  TokensByProjectRow,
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
  WindowQuery,
}

const BASE = ''

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init)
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
  return res.json() as Promise<T>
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
  systemHealth: () => apiFetch<SystemHealth>('/api/system/health'),
  systemState: () => apiFetch<Record<string, string>>('/api/system/state'),
  summary: () => apiFetch<Summary>('/api/summary'),
  attention: () =>
    apiFetch<{ issues: AttentionIssue[]; all_clear: boolean }>(
      '/api/attention',
    ),

  sessions: (params?: Record<string, string>) =>
    apiFetch<SessionsResponse>(`/api/sessions?${new URLSearchParams(params)}`),
  sessionDetails: (id: string) => apiFetch(`/api/sessions/${id}`),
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
    apiFetch<CacheResponse>(`/api/usage/cache?range=${range}`),
  toolLatency: (range: string) =>
    apiFetch<{ tools: ToolLatency[] }>(`/api/tools/latency?range=${range}`),
  hookActivity: (range: string) =>
    apiFetch(`/api/hooks/activity?range=${range}`),
  agentFanout: (range: string) =>
    apiFetch(`/api/tools/agent-fanout?range=${range}`),
  editDecisions: (range: string) =>
    apiFetch(`/api/tools/edit-decisions?range=${range}`),
  productivity: (range: string) =>
    apiFetch(`/api/activity/productivity?range=${range}`),
  pressure: () => apiFetch(`/api/system/pressure`),

  mcp: (range = '7d') =>
    apiFetch<{ servers: McpServer[] }>(`/api/mcp?range=${range}`),
  mcpTools: (server: string, range = '7d') =>
    apiFetch<{ server: string; tools: McpTool[] }>(
      `/api/mcp/${encodeURIComponent(server)}/tools?range=${range}`,
    ),

  skills: (params?: Record<string, string>) =>
    apiFetch<{ skills: Skill[] }>(`/api/skills?${new URLSearchParams(params)}`),
  syncSkills: () => apiFetch('/api/skills/sync', { method: 'POST' }),
  updateSkillAutonomy: (name: string, level: string) =>
    apiFetch(`/api/skills/${encodeURIComponent(name)}/autonomy`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autonomy_level: level }),
    }),

  toolSequences: (range: string) =>
    apiFetch<ToolSequencesResponse>(`/api/tools/sequences?range=${range}`),
  cacheRegression: () =>
    apiFetch<CacheRegressionResponse>('/api/usage/cache/regression'),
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
    apiFetch<EditMissesResponse>(`/api/tools/edit-misses?range=${range}`),

  tokensTimeline: (q: TokensQuery) =>
    apiFetch<TokensTimelineResponse>(`/api/tokens/timeline?${tokensQs(q)}`),
  tokensSummary: (q: TokensQuery) =>
    apiFetch<TokensSummaryResponse>(`/api/tokens/summary?${tokensQs(q)}`),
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
  tokensByProject: (q: TokensQuery) =>
    apiFetch<TokensByProjectResponse>(
      `/api/tokens/by-project?${tokensQs(q, { omitCwd: true })}`,
    ),
  tokensPromptDistribution: (q: TokensQuery) =>
    apiFetch<TokensPromptDistributionResponse>(
      `/api/tokens/prompt-distribution?${tokensQs(q)}`,
    ),

  sync: () => apiFetch('/api/sync', { method: 'POST' }),

  accounts: () => apiFetch<AccountsResponse>('/api/accounts'),
  switchAccount: (id: string) =>
    apiFetch<{ ok: boolean; switched_to: string }>(
      `/api/accounts/${id}/switch`,
      { method: 'POST' },
    ),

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
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  cancelTask: (id: string) =>
    apiFetch(`/api/tasks/${id}/cancel`, { method: 'PATCH' }),
  approveTask: (id: string) =>
    apiFetch(`/api/tasks/${id}/approve`, { method: 'POST' }),
  rerunTask: (id: string) =>
    apiFetch(`/api/tasks/${id}/rerun`, { method: 'POST' }),
  deleteTask: (id: string) =>
    apiFetch(`/api/tasks/${id}`, { method: 'DELETE' }),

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
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateSchedule: (id: string, body: Record<string, unknown>) =>
    apiFetch(`/api/schedules/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteSchedule: (id: string) =>
    apiFetch(`/api/schedules/${id}`, { method: 'DELETE' }),

  // Phase 2 — Decisions
  decisions: (status?: string) =>
    apiFetch<{ decisions: unknown[] }>(
      `/api/decisions${status ? `?status=${status}` : ''}`,
    ),
  answerDecision: (id: string, answer: string) =>
    apiFetch(`/api/decisions/${id}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer }),
    }),
  dismissDecision: (id: string) =>
    apiFetch(`/api/decisions/${id}/dismiss`, { method: 'POST' }),

  // Phase 2 — Inbox
  inbox: (unreadOnly?: boolean) =>
    apiFetch<{ messages: unknown[]; unread_count: number }>(
      `/api/inbox${unreadOnly ? '?unread=true' : ''}`,
    ),
  markInboxRead: (id: string) =>
    apiFetch(`/api/inbox/${id}/read`, { method: 'POST' }),
  deleteInboxMessage: (id: string) =>
    apiFetch(`/api/inbox/${id}`, { method: 'DELETE' }),

  // Diary — user-authored notes at ~/.claude/diary/YYYY-MM-DD.md
  diaryEntries: () =>
    apiFetch<{ entries: DiaryEntrySummary[] }>('/api/diary/entries'),
  diaryEntry: (date: string) =>
    apiFetch<DiaryEntry>(`/api/diary/entries/${date}`),
  diaryAppend: (text: string) =>
    apiFetch<{ date: string; time: string; size_bytes: number }>(
      '/api/diary/append',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      },
    ),
  diaryOpenInEditor: (date: string) =>
    apiFetch<{ ok: boolean; launcher: string }>('/api/diary/open-in-editor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date }),
    }),

  // Claude settings
  ccSettings: () =>
    apiFetch<{ settings: ClaudeSettings; parseError?: boolean }>(
      '/api/cc-settings',
    ),
  saveCcSettings: (settings: ClaudeSettings) =>
    apiFetch<{ ok: boolean }>('/api/cc-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }),
  ccSettingsBackups: () =>
    apiFetch<{ backups: ClaudeSettingsBackup[] }>('/api/cc-settings/backups'),
  restoreCcSettingsBackup: (filename: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/cc-settings/backups/${encodeURIComponent(filename)}/restore`,
      { method: 'POST' },
    ),
  deleteCcSettingsBackup: (filename: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/cc-settings/backups/${encodeURIComponent(filename)}`,
      { method: 'DELETE' },
    ),

  // Phase 2 — Emergency stop
  emergencyStop: (taskId?: string) =>
    apiFetch('/api/system/emergency-stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(taskId ? { task_id: taskId } : {}),
    }),
  emergencyStopStatus: () =>
    apiFetch<{ running: number; queued: number }>(
      '/api/system/emergency-stop/status',
    ),
}
