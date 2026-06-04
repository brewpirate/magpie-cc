import type {
  AccountTimelineResponse,
  AgentFanoutResponse,
  LiveSession,
  LiveSessionsResponse,
  McpServer,
  McpServersResponse,
  McpTool,
  McpToolsResponse,
  ObsByProjectResponse,
  Session,
  Skill,
  SkillsResponse,
  TagsResponse,
  ToolLatencyResponse,
  UsageHistoryResponse,
} from '@magpie/core'
import {
  AccountTimelineResponseSchema,
  AgentFanoutResponseSchema,
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  CompactionCliffResponseSchema,
  CostByOutcomeResponseSchema,
  DecisionLatencyResponseSchema,
  EditMissesResponseSchema,
  LiveSessionsResponseSchema,
  McpServersResponseSchema,
  McpToolsResponseSchema,
  ObsByProjectResponseSchema,
  ProjectCacheResponseSchema,
  ProjectDetailSchema,
  ProjectListResponseSchema,
  ProjectMemoryAuditSchema,
  ProjectMemoryDetailSchema,
  ProjectMemoryListResponseSchema,
  ProjectModelsResponseSchema,
  ProjectSessionsResponseSchema,
  ProjectSubagentsResponseSchema,
  ProjectTimelineResponseSchema,
  ProjectTokenTrendResponseSchema,
  ProjectToolErrorsResponseSchema,
  ProjectToolsResponseSchema,
  SessionDetailResponseSchema,
  SessionOutcomesResponseSchema,
  SessionsResponseSchema,
  SkillsResponseSchema,
  TagsResponseSchema,
  TokensByModelResponseSchema,
  TokensByProjectResponseSchema,
  TokensByToolResponseSchema,
  TokensCacheLeverageResponseSchema,
  TokensPromptDistributionResponseSchema,
  TokensSessionsResponseSchema,
  TokensSummaryResponseSchema,
  TokensTimelineResponseSchema,
  TokenUsageResponseSchema,
  ToolLatencyResponseSchema,
  ToolSequencesResponseSchema,
  UsageHistoryResponseSchema,
} from '@magpie/core'
import type { ZodType } from 'zod'
import type {
  DashboardPageResponse,
  DashboardPagesListResponse,
  PageDefaults,
  PageManifestEntry,
  PageTemplateResponse,
  PageTemplatesListResponse,
} from './schemas'
import {
  ClaudeStatusSchema,
  DashboardPageResponseSchema,
  DashboardPagesListResponseSchema,
  PageTemplateResponseSchema,
  PageTemplatesListResponseSchema,
  EditDecisionsResponseSchema,
  HookActivityResponseSchema,
  OpsConfigSchema,
  PressureDataSchema,
  ProductivityResponseSchema,
  SessionSignalsResponseSchema,
  TerminalAuthModeSchema,
  TerminalConfigResponseSchema,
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
  FieldNotesBlock,
  FieldNotesEntry,
  FieldNotesEntrySummary,
  FieldNotesLinkTier,
  FieldNotesSessionLink,
  EditDecisionsResponse,
  EditMissesResponse,
  HealthResponse,
  HookActivityResponse,
  ImportAccountBody,
  LoggingConfig,
  OpsConfig,
  OpsConfigBody,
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
  SessionDetailResponse,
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
  TerminalConfigBody,
  TerminalConfigResponse,
  TerminalProjectsList,
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectResponse,
  TokensByProjectRow,
  SessionOutcomesResponse,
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
  FieldNotesBlock,
  FieldNotesEntry,
  FieldNotesEntrySummary,
  FieldNotesLinkTier,
  FieldNotesSessionLink,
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
  SessionDetailResponse,
  SessionEvent,
  SessionsResponse,
  SessionTimeline,
  SessionSignalsResponse,
  SignalLabel,
  SignalLabelJudgment,
  TriageResponse,
  Skill,
  SkillsResponse,
  Subagent,
  Summary,
  SystemHealth,
  Tag,
  TerminalAuthMode,
  TerminalConfigBody,
  TerminalConfigResponse,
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
  SessionOutcomesResponse,
}

/**
 * Origin prefix for every request. Empty so calls are same-origin — the SPA
 * is served by the Hono API itself in production, so relative paths reach the
 * server without a hardcoded host. A non-empty value would only be needed if
 * the dashboard were ever served from a different origin than the API.
 */
const BASE = ''

/**
 * Single fetch chokepoint every `api.*` call routes through. Centralises the
 * three things every endpoint needs identically: prepending {@link BASE},
 * turning a non-2xx response into a thrown `Error` (preferring the server's
 * `{error}` JSON shape), and optionally validating the body against a Zod
 * schema so a drifted server contract fails loudly at the boundary instead of
 * surfacing as a downstream `undefined`.
 */
async function apiFetch<T>(
  path: string,
  opts?: { init?: RequestInit; schema?: ZodType<T> },
): Promise<T> {
  const response = await fetch(`${BASE}${path}`, opts?.init)
  if (!response.ok) {
    // Prefer the server's structured `{error: "..."}` JSON when present —
    // matches the shape every route in this codebase uses for errors. Fall
    // back to plain text (HTML error pages, raw exceptions) so we never
    // throw a bare status without context.
    let message = `${response.status} ${response.url}`
    const body = await response.text().catch(() => '')
    if (body) {
      try {
        const parsed = JSON.parse(body) as { error?: string }
        if (parsed.error) message = parsed.error
        else message = `${message} — ${body.slice(0, 200)}`
      } catch {
        message = `${message} — ${body.slice(0, 200)}`
      }
    }
    throw new Error(message)
  }
  // 204 No Content has no body — return null so callers that opted in to
  // `<null>` get the expected value without `res.json()` throwing.
  if (response.status === 204) {
    return null as T
  }
  const data = (await response.json()) as T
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

/**
 * Serialize a TokensQuery to a URL search string. `cwd` is included by default
 * when present and truthy; `omitCwd: true` strips it for endpoints (notably
 * /by-project) that intentionally ignore the cwd filter — keeps the URL
 * honest by not carrying parameters the server discards.
 */
function tokensQs(
  query: TokensQuery,
  opts: { omitCwd?: boolean } = {},
): string {
  const searchParams = new URLSearchParams()
  if ('range' in query) searchParams.set('range', query.range)
  else {
    searchParams.set('from', query.from)
    searchParams.set('to', query.to)
  }
  if (query.cwd && !opts.omitCwd) searchParams.set('cwd', query.cwd)
  // Issue #306, Phase 4. Threaded for every tokens endpoint identically —
  // the server's account-facet predicate short-circuits on omission so
  // unfiltered calls stay cheap.
  if (query.account_id) searchParams.set('account_id', query.account_id)
  return searchParams.toString()
}

/**
 * Builds the `?key=value&…` query-string suffix for an endpoint from a bag of
 * optional params, returning `''` when nothing is set (so callers can append
 * it unconditionally without producing a dangling `?`). `undefined`, `null`,
 * and empty-string values are skipped; numbers are stringified.
 *
 * Replaces the hand-rolled `new URLSearchParams()` + per-key `if (…) set(…)`
 * + `query ? '?'+query : ''` block that `sessionConversation`,
 * `subagentConversation`, `usageHistory`, and `accountTimeline` each repeated.
 * The "skip empties, stringify, prefix with `?` only when non-empty" knowledge
 * lives here once.
 *
 * @param params - Query keys mapped to their optional values
 * @returns A `?…` suffix, or an empty string when no params are set
 */
function buildQuerySuffix(
  params: Record<string, string | number | undefined | null>,
): string {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    searchParams.set(key, String(value))
  }
  const queryString = searchParams.toString()
  return queryString ? `?${queryString}` : ''
}

/**
 * The dashboard's full API client — one method per server endpoint,
 * each returning a Zod-parsed response. `useQueries.ts` hooks reference
 * methods here; routes / components never call `fetch` directly.
 * Adding a new endpoint = adding a method here plus a hook in useQueries.
 */
export const api = {
  health: (): Promise<HealthResponse> =>
    apiFetch<HealthResponse>('/api/health'),
  claudeStatus: (): Promise<ClaudeStatus> =>
    apiFetch<ClaudeStatus>('/api/status/claude', {
      schema: ClaudeStatusSchema,
    }),
  systemHealth: (): Promise<SystemHealth> =>
    apiFetch<SystemHealth>('/api/system/health'),
  systemState: (): Promise<Record<string, string>> =>
    apiFetch<Record<string, string>>('/api/system/state'),
  summary: (): Promise<Summary> => apiFetch<Summary>('/api/summary'),
  attention: (): Promise<{ issues: AttentionIssue[]; all_clear: boolean }> =>
    apiFetch<{ issues: AttentionIssue[]; all_clear: boolean }>(
      '/api/attention',
    ),

  sessions: (params?: Record<string, string>): Promise<SessionsResponse> =>
    apiFetch<SessionsResponse>(`/api/sessions?${new URLSearchParams(params)}`, {
      schema: SessionsResponseSchema,
    }),
  triageSessions: (params?: Record<string, string>): Promise<TriageResponse> =>
    apiFetch<TriageResponse>(
      `/api/triage/sessions?${new URLSearchParams(params)}`,
    ),
  sessionSignals: (sessionId: string): Promise<SessionSignalsResponse> =>
    apiFetch<SessionSignalsResponse>(
      `/api/triage/sessions/${sessionId}/signals`,
      { schema: SessionSignalsResponseSchema },
    ),
  judgeSignalFire: (
    sessionId: string,
    body: {
      signal_kind: string
      anchor_uuid: string
      judgment: SignalLabelJudgment
      notes?: string | null
    },
  ): Promise<SignalLabel> =>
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
  ): Promise<null> =>
    apiFetch<null>(`/api/triage/sessions/${sessionId}/signals/judge`, {
      init: {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  sessionDetails: (id: string): Promise<SessionDetailResponse> =>
    apiFetch<SessionDetailResponse>(`/api/sessions/${id}`, {
      schema: SessionDetailResponseSchema,
    }),

  // Issue #155 — provision a placeholder row at claude-launch time so the
  // 5 s `/api/sessions/:id` poll stops returning 404 between `claude
  // --session-id` and the first user message that creates the JSONL.
  // Idempotent server-side, so safe to fire-and-forget from the dashboard.
  createSession: (opts: { id: string; cwd: string }): Promise<Session> =>
    apiFetch<Session>(`/api/sessions/${opts.id}`, {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: opts.cwd }),
      },
    }),

  // Session rename + tag bridge (issue #113 Phase 2).
  renameSession: (id: string, userTitle: string | null): Promise<Session> =>
    apiFetch<Session>(`/api/sessions/${id}/title`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_title: userTitle }),
      },
    }),
  attachTag: (sessionId: string, tagId: string): Promise<null> =>
    apiFetch<null>(`/api/sessions/${sessionId}/tags/${tagId}`, {
      init: { method: 'POST' },
    }),
  detachTag: (sessionId: string, tagId: string): Promise<null> =>
    apiFetch<null>(`/api/sessions/${sessionId}/tags/${tagId}`, {
      init: { method: 'DELETE' },
    }),

  // Tag CRUD (issue #113 Phase 2). createTag is idempotent — POST with a
  // duplicate slug returns the existing tag rather than erroring, so callers
  // (e.g. the "quick tag" command-palette flow) don't need to check first.
  tags: (): Promise<TagsResponse> =>
    apiFetch<TagsResponse>('/api/tags', { schema: TagsResponseSchema }),
  createTag: (name: string): Promise<Tag> =>
    apiFetch<Tag>('/api/tags', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      },
    }),
  patchTag: (id: string, name: string): Promise<Tag> =>
    apiFetch<Tag>(`/api/tags/${id}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      },
    }),
  deleteTag: (id: string): Promise<{ ok: true }> =>
    apiFetch<{ ok: true }>(`/api/tags/${id}`, {
      init: { method: 'DELETE' },
    }),

  sessionConversation: (
    id: string,
    params?: { from?: string; to?: string; limit?: number; offset?: number },
  ): Promise<{
    session_id: string
    cwd: string | null
    total: number
    events: SessionEvent[]
  }> => {
    const suffix = buildQuerySuffix({
      from: params?.from,
      to: params?.to,
      limit: params?.limit,
      offset: params?.offset,
    })
    return apiFetch<{
      session_id: string
      cwd: string | null
      total: number
      events: SessionEvent[]
    }>(`/api/sessions/${id}/conversation${suffix}`)
  },
  sessionTimeline: (id: string): Promise<SessionTimeline> =>
    apiFetch<SessionTimeline>(`/api/sessions/${id}/timeline`),
  sessionSubagents: (
    id: string,
  ): Promise<{ session_id: string; subagents: Subagent[] }> =>
    apiFetch<{ session_id: string; subagents: Subagent[] }>(
      `/api/sessions/${id}/subagents`,
    ),
  subagentConversation: (
    parentId: string,
    agentId: string,
    params?: { from?: string; to?: string; limit?: number; offset?: number },
  ): Promise<{
    agent_id: string
    parent_session_id: string
    cwd: string | null
    total: number
    events: SessionEvent[]
  }> => {
    const suffix = buildQuerySuffix({
      from: params?.from,
      to: params?.to,
      limit: params?.limit,
      offset: params?.offset,
    })
    return apiFetch<{
      agent_id: string
      parent_session_id: string
      cwd: string | null
      total: number
      events: SessionEvent[]
    }>(`/api/sessions/${parentId}/subagents/${agentId}/conversation${suffix}`)
  },
  liveSessions: (): Promise<LiveSessionsResponse> =>
    apiFetch<LiveSessionsResponse>('/api/sessions/live', {
      schema: LiveSessionsResponseSchema,
    }),
  liveSessionState: (sid: string): Promise<unknown> =>
    apiFetch(`/api/sessions/live/${sid}/state`),
  sessionOutcomes: (range: string): Promise<SessionOutcomesResponse> =>
    apiFetch<SessionOutcomesResponse>(`/api/sessions/outcomes?range=${range}`, {
      schema: SessionOutcomesResponseSchema,
    }),
  sessionsByProject: (range: string): Promise<ObsByProjectResponse> =>
    apiFetch<ObsByProjectResponse>(`/api/sessions/by-project?range=${range}`, {
      schema: ObsByProjectResponseSchema,
    }),

  tokenUsage: (range: string): Promise<TokenUsageResponse> =>
    apiFetch<TokenUsageResponse>(`/api/usage/tokens?range=${range}`, {
      schema: TokenUsageResponseSchema,
    }),
  cacheEfficiency: (range: string): Promise<CacheResponse> =>
    apiFetch<CacheResponse>(`/api/usage/cache?range=${range}`, {
      schema: CacheResponseSchema,
    }),
  toolLatency: (query: TokensQuery): Promise<ToolLatencyResponse> => {
    const range = 'range' in query ? query.range : '7d'
    const searchParams = new URLSearchParams({ range })
    if (query.cwd) searchParams.set('cwd', query.cwd)
    return apiFetch<ToolLatencyResponse>(`/api/tools/latency?${searchParams}`, {
      schema: ToolLatencyResponseSchema,
    })
  },
  hookActivity: (range: string): Promise<HookActivityResponse> =>
    apiFetch<HookActivityResponse>(`/api/hooks/activity?range=${range}`, {
      schema: HookActivityResponseSchema,
    }),
  agentFanout: (range: string): Promise<AgentFanoutResponse> =>
    apiFetch<AgentFanoutResponse>(`/api/tools/agent-fanout?range=${range}`, {
      schema: AgentFanoutResponseSchema,
    }),
  editDecisions: (range: string): Promise<EditDecisionsResponse> =>
    apiFetch<EditDecisionsResponse>(
      `/api/tools/edit-decisions?range=${range}`,
      {
        schema: EditDecisionsResponseSchema,
      },
    ),
  productivity: (range: string): Promise<ProductivityResponse> =>
    apiFetch<ProductivityResponse>(
      `/api/activity/productivity?range=${range}`,
      {
        schema: ProductivityResponseSchema,
      },
    ),
  pressure: (): Promise<PressureData> =>
    apiFetch<PressureData>(`/api/system/pressure`, {
      schema: PressureDataSchema,
    }),

  mcp: (range = '7d'): Promise<McpServersResponse> =>
    apiFetch<McpServersResponse>(`/api/mcp?range=${range}`, {
      schema: McpServersResponseSchema,
    }),
  mcpTools: (server: string, range = '7d'): Promise<McpToolsResponse> =>
    apiFetch<McpToolsResponse>(
      `/api/mcp/${encodeURIComponent(server)}/tools?range=${range}`,
      { schema: McpToolsResponseSchema },
    ),

  skills: (params?: Record<string, string>): Promise<SkillsResponse> =>
    apiFetch<SkillsResponse>(`/api/skills?${new URLSearchParams(params)}`, {
      schema: SkillsResponseSchema,
    }),
  syncSkills: (): Promise<unknown> =>
    apiFetch('/api/skills/sync', { init: { method: 'POST' } }),
  updateSkillAutonomy: (name: string, level: string): Promise<unknown> =>
    apiFetch(`/api/skills/${encodeURIComponent(name)}/autonomy`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autonomy_level: level }),
      },
    }),

  toolSequences: (range: string): Promise<ToolSequencesResponse> =>
    apiFetch<ToolSequencesResponse>(`/api/tools/sequences?range=${range}`, {
      schema: ToolSequencesResponseSchema,
    }),
  cacheRegression: (): Promise<CacheRegressionResponse> =>
    apiFetch<CacheRegressionResponse>('/api/usage/cache/regression', {
      schema: CacheRegressionResponseSchema,
    }),
  costByOutcome: (range: string): Promise<CostByOutcomeResponse> =>
    apiFetch<CostByOutcomeResponse>(
      `/api/sessions/cost-by-outcome?range=${range}`,
      { schema: CostByOutcomeResponseSchema },
    ),
  decisionLatency: (range: string): Promise<DecisionLatencyResponse> =>
    apiFetch<DecisionLatencyResponse>(`/api/decisions/latency?range=${range}`, {
      schema: DecisionLatencyResponseSchema,
    }),
  compactionCliff: (range: string): Promise<CompactionCliffResponse> =>
    apiFetch<CompactionCliffResponse>(
      `/api/sessions/compaction-cliff?range=${range}`,
      { schema: CompactionCliffResponseSchema },
    ),
  editMisses: (range: string): Promise<EditMissesResponse> =>
    apiFetch<EditMissesResponse>(`/api/tools/edit-misses?range=${range}`, {
      schema: EditMissesResponseSchema,
    }),

  tokensTimeline: (query: TokensQuery): Promise<TokensTimelineResponse> =>
    apiFetch<TokensTimelineResponse>(
      `/api/tokens/timeline?${tokensQs(query)}`,
      { schema: TokensTimelineResponseSchema },
    ),
  tokensSummary: (query: TokensQuery): Promise<TokensSummaryResponse> =>
    apiFetch<TokensSummaryResponse>(`/api/tokens/summary?${tokensQs(query)}`, {
      schema: TokensSummaryResponseSchema,
    }),
  tokensSessions: (
    query: TokensQuery,
    opts?: { limit?: number; offset?: number; sort?: TokensSort },
  ): Promise<TokensSessionsResponse> => {
    const searchParams = new URLSearchParams(tokensQs(query))
    if (opts?.limit != null) searchParams.set('limit', String(opts.limit))
    if (opts?.offset != null) searchParams.set('offset', String(opts.offset))
    if (opts?.sort) searchParams.set('sort', opts.sort)
    return apiFetch<TokensSessionsResponse>(
      `/api/tokens/sessions?${searchParams.toString()}`,
      { schema: TokensSessionsResponseSchema },
    )
  },
  tokensCacheLeverage: (
    query: TokensQuery,
  ): Promise<TokensCacheLeverageResponse> =>
    apiFetch<TokensCacheLeverageResponse>(
      `/api/tokens/cache-leverage?${tokensQs(query)}`,
      { schema: TokensCacheLeverageResponseSchema },
    ),
  tokensByModel: (query: TokensQuery): Promise<TokensByModelResponse> =>
    apiFetch<TokensByModelResponse>(`/api/tokens/by-model?${tokensQs(query)}`, {
      schema: TokensByModelResponseSchema,
    }),
  tokensByTool: (query: TokensQuery): Promise<TokensByToolResponse> =>
    apiFetch<TokensByToolResponse>(`/api/tokens/by-tool?${tokensQs(query)}`, {
      schema: TokensByToolResponseSchema,
    }),
  tokensByProject: (query: TokensQuery): Promise<TokensByProjectResponse> =>
    apiFetch<TokensByProjectResponse>(
      `/api/tokens/by-project?${tokensQs(query, { omitCwd: true })}`,
      { schema: TokensByProjectResponseSchema },
    ),
  tokensPromptDistribution: (
    query: TokensQuery,
  ): Promise<TokensPromptDistributionResponse> =>
    apiFetch<TokensPromptDistributionResponse>(
      `/api/tokens/prompt-distribution?${tokensQs(query)}`,
      { schema: TokensPromptDistributionResponseSchema },
    ),

  sync: (): Promise<unknown> =>
    apiFetch('/api/sync', { init: { method: 'POST' } }),

  currentIdentity: (): Promise<CurrentIdentity> =>
    apiFetch<CurrentIdentity>('/api/accounts/current-identity'),
  usageLimits: (): Promise<UsageLimits> =>
    apiFetch<UsageLimits>('/api/accounts/usage-limits'),
  accounts: (): Promise<AccountsResponse> =>
    apiFetch<AccountsResponse>('/api/accounts'),
  accountsVersion: (): Promise<{ version: number }> =>
    apiFetch<{ version: number }>('/api/accounts/version'),
  usageHistory: (opts: {
    accountId?: string
    from?: string
    to?: string
  }): Promise<UsageHistoryResponse> => {
    const suffix = buildQuerySuffix({
      account_id: opts.accountId,
      from: opts.from,
      to: opts.to,
    })
    return apiFetch<UsageHistoryResponse>(
      `/api/accounts/usage-history${suffix}`,
      { schema: UsageHistoryResponseSchema },
    )
  },
  accountTimeline: (opts: {
    from?: string
    to?: string
  }): Promise<AccountTimelineResponse> => {
    const suffix = buildQuerySuffix({ from: opts.from, to: opts.to })
    return apiFetch<AccountTimelineResponse>(
      `/api/accounts/timeline${suffix}`,
      { schema: AccountTimelineResponseSchema },
    )
  },
  switchAccount: (id: string): Promise<{ ok: boolean; switched_to: string }> =>
    apiFetch<{ ok: boolean; switched_to: string }>(
      `/api/accounts/${id}/switch`,
      {
        init: { method: 'POST' },
      },
    ),
  importAccount: (
    body: ImportAccountBody,
  ): Promise<{ ok: boolean; id: string }> =>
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
  ): Promise<ClaudeAccount> =>
    apiFetch<ClaudeAccount>(`/api/accounts/${id}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      },
    }),
  deleteAccount: (id: string): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(`/api/accounts/${id}`, {
      init: { method: 'DELETE' },
    }),

  terminalConfig: (): Promise<TerminalConfigResponse> =>
    apiFetch<TerminalConfigResponse>('/api/config/terminal', {
      schema: TerminalConfigResponseSchema,
    }),
  terminalAuthMode: (): Promise<TerminalAuthMode> =>
    apiFetch<TerminalAuthMode>('/api/terminal/config', {
      schema: TerminalAuthModeSchema,
    }),
  terminalProjectsList: (): Promise<TerminalProjectsList> =>
    apiFetch<TerminalProjectsList>('/api/sessions/projects/list', {
      schema: TerminalProjectsListSchema,
    }),
  saveTerminalConfig: (config: TerminalConfigBody): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>('/api/config/terminal', {
      init: {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(config),
      },
    }),
  loggingConfig: (): Promise<LoggingConfig> =>
    apiFetch<LoggingConfig>('/api/config/logging'),
  opsConfig: (): Promise<OpsConfig> =>
    apiFetch<OpsConfig>('/api/config/ops', { schema: OpsConfigSchema }),
  saveOpsConfig: (body: OpsConfigBody): Promise<OpsConfig> =>
    apiFetch<OpsConfig>('/api/config/ops', {
      schema: OpsConfigSchema,
      init: {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  saveLoggingConfig: (
    config: Partial<LoggingConfig>,
  ): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>('/api/config/logging', {
      init: {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(config),
      },
    }),
  verifyTotp: (code: string): Promise<TotpSession> =>
    apiFetch<TotpSession>('/api/terminal/totp/verify', {
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      },
    }),
  totpSetup: (): Promise<{ secret: string; uri: string }> =>
    apiFetch<{ secret: string; uri: string }>('/api/terminal/totp/setup', {
      init: { method: 'POST' },
    }),
  totpConfirm: (secret: string, code: string): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>('/api/terminal/totp/confirm', {
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret, code }),
      },
    }),
  totpDisable: (): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>('/api/terminal/totp/disable', {
      init: { method: 'POST' },
    }),

  // Phase 2 — Tasks
  tasks: (
    params?: Record<string, string>,
  ): Promise<{ total: number; tasks: unknown[] }> =>
    apiFetch<{ total: number; tasks: unknown[] }>(
      `/api/tasks?${new URLSearchParams(params)}`,
    ),
  task: (id: string): Promise<{ task: unknown; tools: unknown[] }> =>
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
  }): Promise<unknown> =>
    apiFetch('/api/tasks', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  cancelTask: (id: string): Promise<unknown> =>
    apiFetch(`/api/tasks/${id}/cancel`, { init: { method: 'PATCH' } }),
  approveTask: (id: string): Promise<unknown> =>
    apiFetch(`/api/tasks/${id}/approve`, { init: { method: 'POST' } }),
  rerunTask: (id: string): Promise<unknown> =>
    apiFetch(`/api/tasks/${id}/rerun`, { init: { method: 'POST' } }),
  deleteTask: (id: string): Promise<unknown> =>
    apiFetch(`/api/tasks/${id}`, { init: { method: 'DELETE' } }),

  // Phase 2 — Schedules
  schedules: (): Promise<{ schedules: unknown[] }> =>
    apiFetch<{ schedules: unknown[] }>('/api/schedules'),
  createSchedule: (body: {
    title: string
    cron: string
    prompt: string
    cwd?: string
    model?: string
  }): Promise<unknown> =>
    apiFetch('/api/schedules', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  updateSchedule: (
    id: string,
    body: Record<string, unknown>,
  ): Promise<unknown> =>
    apiFetch(`/api/schedules/${id}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    }),
  deleteSchedule: (id: string): Promise<unknown> =>
    apiFetch(`/api/schedules/${id}`, { init: { method: 'DELETE' } }),

  // Phase 2 — Decisions
  decisions: (status?: string): Promise<{ decisions: unknown[] }> =>
    apiFetch<{ decisions: unknown[] }>(
      `/api/decisions${status ? `?status=${status}` : ''}`,
    ),
  answerDecision: (id: string, answer: string): Promise<unknown> =>
    apiFetch(`/api/decisions/${id}/answer`, {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      },
    }),
  dismissDecision: (id: string): Promise<unknown> =>
    apiFetch(`/api/decisions/${id}/dismiss`, { init: { method: 'POST' } }),

  // Phase 2 — Inbox
  inbox: (
    unreadOnly?: boolean,
  ): Promise<{ messages: unknown[]; unread_count: number }> =>
    apiFetch<{ messages: unknown[]; unread_count: number }>(
      `/api/inbox${unreadOnly ? '?unread=true' : ''}`,
    ),
  markInboxRead: (id: string): Promise<unknown> =>
    apiFetch(`/api/inbox/${id}/read`, { init: { method: 'POST' } }),
  deleteInboxMessage: (id: string): Promise<unknown> =>
    apiFetch(`/api/inbox/${id}`, { init: { method: 'DELETE' } }),

  // Field Notes — user-authored notes at ~/.claude/field-notes/YYYY-MM-DD.md
  fieldNotesEntries: (): Promise<{ entries: FieldNotesEntrySummary[] }> =>
    apiFetch<{ entries: FieldNotesEntrySummary[] }>('/api/field-notes/entries'),
  fieldNotesEntry: (date: string): Promise<FieldNotesEntry> =>
    apiFetch<FieldNotesEntry>(`/api/field-notes/entries/${date}`),
  fieldNotesAppend: (
    text: string,
  ): Promise<{ date: string; time: string; size_bytes: number }> =>
    apiFetch<{ date: string; time: string; size_bytes: number }>(
      '/api/field-notes/append',
      {
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        },
      },
    ),
  fieldNotesOpenInEditor: (
    date: string,
  ): Promise<{ ok: boolean; launcher: string }> =>
    apiFetch<{ ok: boolean; launcher: string }>(
      '/api/field-notes/open-in-editor',
      {
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date }),
        },
      },
    ),

  // Claude settings
  ccSettings: (): Promise<{ settings: ClaudeSettings; parseError?: boolean }> =>
    apiFetch<{ settings: ClaudeSettings; parseError?: boolean }>(
      '/api/cc-settings',
    ),
  saveCcSettings: (settings: ClaudeSettings): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>('/api/cc-settings', {
      init: {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      },
    }),
  ccSettingsBackups: (): Promise<{ backups: ClaudeSettingsBackup[] }> =>
    apiFetch<{ backups: ClaudeSettingsBackup[] }>('/api/cc-settings/backups'),
  restoreCcSettingsBackup: (filename: string): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(
      `/api/cc-settings/backups/${encodeURIComponent(filename)}/restore`,
      { init: { method: 'POST' } },
    ),
  deleteCcSettingsBackup: (filename: string): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(
      `/api/cc-settings/backups/${encodeURIComponent(filename)}`,
      { init: { method: 'DELETE' } },
    ),

  // Phase 2 — Emergency stop
  emergencyStop: (taskId?: string): Promise<unknown> =>
    apiFetch('/api/system/emergency-stop', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(taskId ? { task_id: taskId } : {}),
      },
    }),
  emergencyStopStatus: (): Promise<{ running: number; queued: number }> =>
    apiFetch<{ running: number; queued: number }>(
      '/api/system/emergency-stop/status',
    ),

  // Projects
  projects: (range = '7d', sort = 'recent'): Promise<ProjectListResponse> =>
    apiFetch<ProjectListResponse>(`/api/projects?range=${range}&sort=${sort}`, {
      schema: ProjectListResponseSchema,
    }),
  projectDetail: (hash: string, range = '7d'): Promise<ProjectDetail> =>
    apiFetch<ProjectDetail>(`/api/projects/${hash}?range=${range}`, {
      schema: ProjectDetailSchema,
    }),
  projectTimeline: (
    hash: string,
    range = '7d',
  ): Promise<ProjectTimelineResponse> =>
    apiFetch<ProjectTimelineResponse>(
      `/api/projects/${hash}/timeline?range=${range}`,
      { schema: ProjectTimelineResponseSchema },
    ),
  projectTools: (hash: string, range = '7d'): Promise<ProjectToolsResponse> =>
    apiFetch<ProjectToolsResponse>(
      `/api/projects/${hash}/tools?range=${range}`,
      { schema: ProjectToolsResponseSchema },
    ),
  projectModels: (hash: string, range = '7d'): Promise<ProjectModelsResponse> =>
    apiFetch<ProjectModelsResponse>(
      `/api/projects/${hash}/models?range=${range}`,
      { schema: ProjectModelsResponseSchema },
    ),
  projectCache: (hash: string, range = '7d'): Promise<ProjectCacheResponse> =>
    apiFetch<ProjectCacheResponse>(
      `/api/projects/${hash}/cache?range=${range}`,
      { schema: ProjectCacheResponseSchema },
    ),
  projectSessions: (
    hash: string,
    page = 1,
    range = '7d',
  ): Promise<ProjectSessionsResponse> =>
    apiFetch<ProjectSessionsResponse>(
      `/api/projects/${hash}/sessions?page=${page}&range=${range}`,
      { schema: ProjectSessionsResponseSchema },
    ),
  projectTokenTrend: (
    hash: string,
    range = '7d',
  ): Promise<ProjectTokenTrendResponse> =>
    apiFetch<ProjectTokenTrendResponse>(
      `/api/projects/${hash}/token-trend?range=${range}`,
      { schema: ProjectTokenTrendResponseSchema },
    ),
  projectToolErrors: (
    hash: string,
    range = '7d',
  ): Promise<ProjectToolErrorsResponse> =>
    apiFetch<ProjectToolErrorsResponse>(
      `/api/projects/${hash}/tool-errors?range=${range}`,
      { schema: ProjectToolErrorsResponseSchema },
    ),
  projectSubagents: (
    hash: string,
    range = '7d',
  ): Promise<ProjectSubagentsResponse> =>
    apiFetch<ProjectSubagentsResponse>(
      `/api/projects/${hash}/subagents?range=${range}`,
      { schema: ProjectSubagentsResponseSchema },
    ),
  projectMemoryList: (hash: string): Promise<ProjectMemoryListResponse> =>
    apiFetch<ProjectMemoryListResponse>(`/api/projects/${hash}/memory`, {
      schema: ProjectMemoryListResponseSchema,
    }),
  projectMemoryDetail: (
    hash: string,
    filename: string,
  ): Promise<ProjectMemoryDetail> =>
    apiFetch<ProjectMemoryDetail>(`/api/projects/${hash}/memory/${filename}`, {
      schema: ProjectMemoryDetailSchema,
    }),
  projectMemoryCreate: (
    hash: string,
    body: { name: string; description: string; type: string; body: string },
  ): Promise<{ filename: string; ok: boolean }> =>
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
  ): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(`/api/projects/${hash}/memory/${filename}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
    }),
  projectMemoryDelete: (
    hash: string,
    filename: string,
  ): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(`/api/projects/${hash}/memory/${filename}`, {
      init: { method: 'DELETE' },
    }),
  projectMemoryDisable: (
    hash: string,
    filename: string,
  ): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(
      `/api/projects/${hash}/memory/${filename}/disable`,
      { init: { method: 'POST' } },
    ),
  projectMemoryEnable: (
    hash: string,
    filename: string,
  ): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(
      `/api/projects/${hash}/memory/${filename}/enable`,
      { init: { method: 'POST' } },
    ),
  projectMemoryAudit: (hash: string): Promise<ProjectMemoryAudit> =>
    apiFetch<ProjectMemoryAudit>(`/api/projects/${hash}/memory/audit`, {
      schema: ProjectMemoryAuditSchema,
    }),
  projectMemoryAuditFix: (hash: string): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>(`/api/projects/${hash}/memory/audit/fix`, {
      init: { method: 'POST' },
    }),

  // User-created dashboard pages (#338 Slice 3+4). Layout persistence for the
  // dynamic /pages/$pageId route lives server-side via these.
  dashboardPages: (): Promise<DashboardPagesListResponse> =>
    apiFetch<DashboardPagesListResponse>('/api/dashboard-pages', {
      schema: DashboardPagesListResponseSchema,
    }),
  dashboardPage: (pageId: string): Promise<DashboardPageResponse> =>
    apiFetch<DashboardPageResponse>(`/api/dashboard-pages/${pageId}`, {
      schema: DashboardPageResponseSchema,
    }),
  createDashboardPage: (
    opts: { name?: string; templateId?: string } = {},
  ): Promise<DashboardPageResponse> =>
    apiFetch<DashboardPageResponse>('/api/dashboard-pages', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      },
      schema: DashboardPageResponseSchema,
    }),
  updateDashboardPageManifest: (opts: {
    pageId: string
    manifest: readonly PageManifestEntry[]
  }): Promise<DashboardPageResponse> =>
    apiFetch<DashboardPageResponse>(
      `/api/dashboard-pages/${opts.pageId}/manifest`,
      {
        init: {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ manifest: opts.manifest }),
        },
        schema: DashboardPageResponseSchema,
      },
    ),
  updateDashboardPage: (opts: {
    pageId: string
    name?: string
    icon?: string | null
    position?: number
  }): Promise<DashboardPageResponse> => {
    const { pageId, ...patch } = opts
    return apiFetch<DashboardPageResponse>(`/api/dashboard-pages/${pageId}`, {
      init: {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      schema: DashboardPageResponseSchema,
    })
  },
  deleteDashboardPage: (pageId: string): Promise<null> =>
    apiFetch<null>(`/api/dashboard-pages/${pageId}`, {
      init: { method: 'DELETE' },
    }),

  // Layout templates (#338 Slice 5): built-in presets + user-saved layouts.
  pageTemplates: (): Promise<PageTemplatesListResponse> =>
    apiFetch<PageTemplatesListResponse>('/api/page-templates', {
      schema: PageTemplatesListResponseSchema,
    }),
  createPageTemplate: (opts: {
    name: string
    description?: string | null
    manifest: readonly PageManifestEntry[]
    page_defaults: PageDefaults
  }): Promise<PageTemplateResponse> =>
    apiFetch<PageTemplateResponse>('/api/page-templates', {
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      },
      schema: PageTemplateResponseSchema,
    }),
  deletePageTemplate: (templateId: string): Promise<null> =>
    apiFetch<null>(`/api/page-templates/${templateId}`, {
      init: { method: 'DELETE' },
    }),
}
