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

// ---- Types ----
export interface HealthResponse {
  ok: boolean
  ts: string
}
export interface SystemHealth {
  ok: boolean
  uptime_ms: number
  memory_rss_mb: number
  otel_last_event_at: string | null
  sync_last_at: string | null
  otel_drops_total: number
  tzname: string
}
export interface Summary {
  today_sessions: number
  today_tokens: number
  today_tools: number
  today_errors: number
}
export interface Session {
  session_id: string
  source: string
  cwd: string | null
  git_branch: string | null
  model: string | null
  started_at: string | null
  ended_at: string | null
  total_tokens: number
  effective_tokens: number
  cost_usd: number | null
  error_count: number
  stop_reason: string | null
  title: string | null
}
export interface SessionsResponse {
  total: number
  page: number
  limit: number
  sessions: Session[]
}
export interface LiveSession extends Session {
  state: string | null
  current_tool: string | null
}
export interface TokenUsageDay {
  date: string
  model: string
  source: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_create_tokens: number
}
export interface TokenUsageResponse {
  totals: Record<string, number | null>
  daily: TokenUsageDay[]
}
export interface CacheResponse {
  hit_rate: number
  low_sample: boolean
  billable_tokens: number
  daily: Array<{ date: string; hit_rate: number; billable_tokens: number }>
}
export interface OutcomeDay {
  date: string
  errored: number
  rate_limited: number
  truncated: number
  unfinished: number
  ok: number
  total: number
}
export interface ToolLatency {
  tool_name: string
  call_count: number
  p50_ms: number | null
  p95_ms: number | null
  max_ms: number | null
  error_rate: number
}
export interface McpServer {
  server: string
  totalCalls: number
  errorCount: number
  avgLatencyMs: number | null
  p95LatencyMs: number | null
}
export interface McpTool {
  tool: string
  callCount: number
  p50Ms: number | null
  p95Ms: number | null
  maxMs: number | null
  errorRate: number
}
export interface Skill {
  name: string
  environment: string
  description: string | null
  path: string
  autonomy_level: string
  user_invocable: number
  script_count: number
  last_modified: string | null
}
export interface AttentionIssue {
  type: string
  message: string
}
export interface Subagent {
  agent_id: string
  parent_tool_use_id: string | null
  agent_type: string | null
  description: string | null
  cwd: string | null
  started_at: string | null
  ended_at: string | null
  duration_ms: number | null
  /** Snapshot at last sync — may diverge from a live JSONL still being appended. */
  event_count: number
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_create_tokens: number
  total_tokens: number
  effective_tokens: number
}

export interface DiaryEntrySummary {
  date: string
  entry_count: number
  preview: string
  size_bytes: number
  modified_at: string
}
export type DiaryLinkTier = 'active-during' | 'adjacent' | 'same-day'

interface DiarySessionLinkBase {
  session_id: string
  cwd: string | null
  title: string | null
  started_at: string | null
  ended_at: string | null
}
export type DiarySessionLink =
  | (DiarySessionLinkBase & { tier: 'active-during' })
  | (DiarySessionLinkBase & { tier: 'adjacent'; delta_seconds: number })
  | (DiarySessionLinkBase & { tier: 'same-day' })

export interface DiaryBlock {
  /** "HH:MM" as written in the file. */
  time: string
  /** Markdown body (no leading `## HH:MM` heading). */
  body: string
  /** Tier-ranked sessions for this block's timestamp; same-day fallback only fires when active+adjacent are empty. */
  sessions: DiarySessionLink[]
}

export interface DiaryEntry {
  date: string
  content: string
  entry_count: number
  size_bytes: number
  modified_at: string
  /** Content before the first `## HH:MM` heading — typically the `# YYYY-MM-DD` title. */
  preamble: string
  blocks: DiaryBlock[]
}

export interface SessionTimeline {
  session_id: string
  started_ms: number
  ended_ms: number | null
  duration_ms: number
  main_lane: Array<{
    timestamp_ms: number
    tool_use_id: string
    tool_name: string
    duration_ms: number | null
    error: string | null
  }>
  agent_lanes: Array<{
    tool_use_id: string
    label: string
    agent_type: string | null
    agent_id: string | null
    started_ms: number
    ended_ms: number
    token_cost: number | null
  }>
  skill_markers: Array<{
    timestamp_ms: number
    skill_name: string | null
    tool_use_id: string
  }>
  error_markers: Array<{
    timestamp_ms: number
    tool_name: string
    message: string
    tool_use_id: string
  }>
}

export interface SessionEvent {
  uuid?: string
  parentUuid?: string | null
  parentToolUseId?: string | null
  type: string
  timestamp?: string
  ts_ms?: number
  forkedFrom?: string | null
  message?: {
    role?: string
    content?: unknown
    usage?: {
      input_tokens?: number
      output_tokens?: number
      cache_read_input_tokens?: number
      cache_creation_input_tokens?: number
    }
  }
  event_index: number
  byte_offset: number
  [extraField: string]: unknown
}
export interface ProductivityTotals {
  [k: string]: number
}
export interface OtelEvent {
  id: number
  event_name: string
  session_id: string | null
  tool_name: string | null
  timestamp: string
  mcp_server_name: string | null
  mcp_tool_name: string | null
  error_message: string | null
}
export interface ToolSequencesResponse {
  transitions: Array<{ from: string; to: string; count: number }>
  thrashing_sessions: Array<{
    session_id: string
    pair: string
    cycles: number
  }>
  low_sample: boolean
}
export interface CacheRegressionResponse {
  today_rate: number
  trailing_median: number
  delta_pct: number
  regression_start_date: string | null
  severity: 'ok' | 'warn' | 'alert'
  low_sample: boolean
}
export interface CostByOutcomeResponse {
  by_outcome: Array<{
    outcome: string
    session_count: number
    total_cost: number
    median_cost: number | null
  }>
  daily: Array<{
    date: string
    errored: number
    rate_limited: number
    truncated: number
    unfinished: number
    ok: number
  }>
}
export interface DecisionLatencyResponse {
  p50_min: number | null
  p95_min: number | null
  max_min: number | null
  pending_past_p95: number
  histogram: Array<{ bucket: string; count: number }>
  low_sample: boolean
}
export interface CompactionCliffResponse {
  sessions: Array<{
    session_id: string
    title: string | null
    compaction_count: number
    cost_usd: number | null
    total_tokens: number | null
    tool_count: number
  }>
  low_sample: boolean
}
export interface EditMissesResponse {
  failure_count: number
  total_edits: number
  failure_rate: number | null
  low_sample: boolean
  daily: Array<{ date: string; failure_count: number; total_edits: number }>
  top_sessions: Array<{ session_id: string; failure_count: number }>
}

// ---- Claude settings (~/.claude/settings.json) ----
export interface ClaudeSettingsHookCommand {
  type: 'command'
  command: string
}
export interface ClaudeSettingsHookRule {
  matcher: string
  hooks: ClaudeSettingsHookCommand[]
}
export interface ClaudeSettingsMcpServer {
  type: 'stdio' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
}
export interface ClaudeSettingsBackup {
  filename: string
  ts: string
  size_bytes: number
}

export interface ClaudeSettings {
  model?: string
  theme?: 'dark' | 'light' | 'system'
  effortLevel?: 'low' | 'medium' | 'high' | 'xhigh'
  alwaysThinkingEnabled?: boolean
  cleanupPeriodDays?: number
  language?: string
  editorMode?: 'normal' | 'vim'
  viewMode?: 'default' | 'verbose' | 'focus'
  preferredNotifChannel?: string
  autoScrollEnabled?: boolean
  showTurnDuration?: boolean
  showThinkingSummaries?: boolean
  env?: Record<string, string>
  permissions?: {
    allow?: string[]
    deny?: string[]
    ask?: string[]
    defaultMode?: string
    additionalDirectories?: string[]
  }
  hooks?: {
    PreToolUse?: ClaudeSettingsHookRule[]
    PostToolUse?: ClaudeSettingsHookRule[]
    Notification?: ClaudeSettingsHookRule[]
    Stop?: ClaudeSettingsHookRule[]
    SubagentStop?: ClaudeSettingsHookRule[]
  }
  attribution?: { commit?: string; pr?: string }
  mcpServers?: Record<string, ClaudeSettingsMcpServer>
  [key: string]: unknown
}

// ---- Account switcher (claude-switch) ----
export interface ClaudeAccount {
  id: string
  identifier: string
  username: string
  description: string
  lastUsed: string | null
  isActive: boolean
}
export interface AccountsResponse {
  accounts: ClaudeAccount[]
  active: string | null
  available: boolean
}

// ---- /tokens page ----
export type WindowQuery =
  | { range: 'today' | '24h' | '7d' | '30d' }
  | { from: string; to: string }
export type TokensQuery = WindowQuery & { cwd?: string }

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

export interface TokensTimelinePoint {
  ts: string
  input: number
  output: number
  cache_read: number
  cache_create: number
  cost_usd: number | null
}
export interface TokensTimelineResponse {
  bucket: 'hour' | 'day'
  points: TokensTimelinePoint[]
}
export interface TokensSummaryResponse {
  total_tokens: number
  effective_tokens: number
  cache_read_share: number | null
  cost_usd: number
  peak_burn_rate: {
    tok_per_min: number
    window_minutes: number
    ts: string
  } | null
}
export interface TokensSessionRow {
  session_id: string
  title: string | null
  cwd: string | null
  model: string | null
  total_tokens: number
  effective_tokens: number
  cost_usd: number | null
  started_at: string | null
}
export interface TokensSessionsResponse {
  items: TokensSessionRow[]
  total: number
}
export type TokensSort = 'effective' | 'tokens' | 'cost' | 'started_at'
export interface TokensByModelRow {
  model: string
  tokens: number
  effective_tokens: number
  cost_usd: number | null
  share: number
}
export interface TokensByModelResponse {
  models: TokensByModelRow[]
}
export interface TokensByProjectRow {
  cwd: string
  tokens: number
  effective_tokens: number
  cost_usd: number | null
  share: number
}
export interface TokensByProjectResponse {
  projects: TokensByProjectRow[]
}

export interface TokensCacheLeverageResponse {
  bucket: 'hour' | 'day'
  points: Array<{ ts: string; hit_rate: number | null; billable: number }>
  create_spikes: Array<{ ts: string; cache_create_tokens: number }>
}
export interface TokensPromptDistributionResponse {
  n: number
  low_sample: boolean
  p50: number | null
  p95: number | null
  max: number | null
  histogram: Array<{ bucket_lo: number; bucket_hi: number; count: number }>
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
