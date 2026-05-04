import { SessionSchema } from '@helios/core'
import { z } from 'zod'

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  ts: z.string(),
})
export type HealthResponse = z.infer<typeof HealthResponseSchema>

export const SystemHealthSchema = z.object({
  ok: z.boolean(),
  uptime_ms: z.number(),
  memory_rss_mb: z.number(),
  otel_last_event_at: z.string().nullable(),
  sync_last_at: z.string().nullable(),
  otel_drops_total: z.number(),
  tzname: z.string(),
})
export type SystemHealth = z.infer<typeof SystemHealthSchema>

export const SummarySchema = z.object({
  today_sessions: z.number(),
  today_tokens: z.number(),
  today_tools: z.number(),
  today_errors: z.number(),
})
export type Summary = z.infer<typeof SummarySchema>

export const AttentionIssueSchema = z.object({
  type: z.string(),
  message: z.string(),
})
export type AttentionIssue = z.infer<typeof AttentionIssueSchema>

export const SessionsResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  sessions: z.array(SessionSchema),
})
export type SessionsResponse = z.infer<typeof SessionsResponseSchema>

export const TokenUsageDaySchema = z.object({
  date: z.string(),
  model: z.string(),
  source: z.string(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
})
export type TokenUsageDay = z.infer<typeof TokenUsageDaySchema>

export const TokenUsageResponseSchema = z.object({
  totals: z.record(z.string(), z.number().nullable()),
  daily: z.array(TokenUsageDaySchema),
})
export type TokenUsageResponse = z.infer<typeof TokenUsageResponseSchema>

export const CacheResponseSchema = z.object({
  hit_rate: z.number(),
  low_sample: z.boolean(),
  billable_tokens: z.number(),
  daily: z.array(
    z.object({
      date: z.string(),
      hit_rate: z.number(),
      billable_tokens: z.number(),
    }),
  ),
})
export type CacheResponse = z.infer<typeof CacheResponseSchema>

export const OutcomeDaySchema = z.object({
  date: z.string(),
  errored: z.number(),
  rate_limited: z.number(),
  truncated: z.number(),
  unfinished: z.number(),
  ok: z.number(),
  total: z.number(),
})
export type OutcomeDay = z.infer<typeof OutcomeDaySchema>

export const ToolLatencySchema = z.object({
  tool_name: z.string(),
  call_count: z.number(),
  p50_ms: z.number().nullable(),
  p95_ms: z.number().nullable(),
  max_ms: z.number().nullable(),
  error_rate: z.number(),
})
export type ToolLatency = z.infer<typeof ToolLatencySchema>

export const SubagentSchema = z.object({
  agent_id: z.string(),
  parent_tool_use_id: z.string().nullable(),
  agent_type: z.string().nullable(),
  description: z.string().nullable(),
  cwd: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  duration_ms: z.number().nullable(),
  event_count: z.number(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_create_tokens: z.number(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
})
export type Subagent = z.infer<typeof SubagentSchema>

export const DiaryEntrySummarySchema = z.object({
  date: z.string(),
  entry_count: z.number(),
  preview: z.string(),
  size_bytes: z.number(),
  modified_at: z.string(),
})
export type DiaryEntrySummary = z.infer<typeof DiaryEntrySummarySchema>

export const DiaryLinkTierSchema = z.enum([
  'active-during',
  'adjacent',
  'same-day',
])
export type DiaryLinkTier = z.infer<typeof DiaryLinkTierSchema>

const DiarySessionLinkBaseSchema = z.object({
  session_id: z.string(),
  cwd: z.string().nullable(),
  title: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
})

export const DiarySessionLinkSchema = z.discriminatedUnion('tier', [
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('active-during') }),
  DiarySessionLinkBaseSchema.extend({
    tier: z.literal('adjacent'),
    delta_seconds: z.number(),
  }),
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('same-day') }),
])
export type DiarySessionLink = z.infer<typeof DiarySessionLinkSchema>

export const DiaryBlockSchema = z.object({
  time: z.string(),
  body: z.string(),
  sessions: z.array(DiarySessionLinkSchema),
})
export type DiaryBlock = z.infer<typeof DiaryBlockSchema>

export const DiaryEntrySchema = z.object({
  date: z.string(),
  content: z.string(),
  entry_count: z.number(),
  size_bytes: z.number(),
  modified_at: z.string(),
  preamble: z.string(),
  blocks: z.array(DiaryBlockSchema),
})
export type DiaryEntry = z.infer<typeof DiaryEntrySchema>

export const SessionTimelineSchema = z.object({
  session_id: z.string(),
  started_ms: z.number(),
  ended_ms: z.number().nullable(),
  duration_ms: z.number(),
  main_lane: z.array(
    z.object({
      timestamp_ms: z.number(),
      tool_use_id: z.string(),
      tool_name: z.string(),
      duration_ms: z.number().nullable(),
      error: z.string().nullable(),
    }),
  ),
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
})
export type SessionTimeline = z.infer<typeof SessionTimelineSchema>

export const SessionEventSchema = z
  .object({
    uuid: z.string().optional(),
    parentUuid: z.string().nullable().optional(),
    parentToolUseId: z.string().nullable().optional(),
    type: z.string(),
    timestamp: z.string().optional(),
    ts_ms: z.number().optional(),
    forkedFrom: z.string().nullable().optional(),
    message: z
      .object({
        role: z.string().optional(),
        content: z.unknown().optional(),
        usage: z
          .object({
            input_tokens: z.number().optional(),
            output_tokens: z.number().optional(),
            cache_read_input_tokens: z.number().optional(),
            cache_creation_input_tokens: z.number().optional(),
          })
          .optional(),
      })
      .optional(),
    event_index: z.number(),
    byte_offset: z.number(),
  })
  .passthrough()
export type SessionEvent = z.infer<typeof SessionEventSchema>

export const ProductivityTotalsSchema = z.record(z.string(), z.number())
export type ProductivityTotals = z.infer<typeof ProductivityTotalsSchema>

export const OtelEventSchema = z.object({
  id: z.number(),
  event_name: z.string(),
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  timestamp: z.string(),
  mcp_server_name: z.string().nullable(),
  mcp_tool_name: z.string().nullable(),
  error_message: z.string().nullable(),
})
export type OtelEvent = z.infer<typeof OtelEventSchema>

export const ToolSequencesResponseSchema = z.object({
  transitions: z.array(
    z.object({ from: z.string(), to: z.string(), count: z.number() }),
  ),
  thrashing_sessions: z.array(
    z.object({
      session_id: z.string(),
      pair: z.string(),
      cycles: z.number(),
    }),
  ),
  low_sample: z.boolean(),
})
export type ToolSequencesResponse = z.infer<typeof ToolSequencesResponseSchema>

export const CacheRegressionResponseSchema = z.object({
  today_rate: z.number(),
  trailing_median: z.number(),
  delta_pct: z.number(),
  regression_start_date: z.string().nullable(),
  severity: z.enum(['ok', 'warn', 'alert']),
  low_sample: z.boolean(),
})
export type CacheRegressionResponse = z.infer<
  typeof CacheRegressionResponseSchema
>

export const CostByOutcomeResponseSchema = z.object({
  by_outcome: z.array(
    z.object({
      outcome: z.string(),
      session_count: z.number(),
      total_cost: z.number(),
      median_cost: z.number().nullable(),
    }),
  ),
  daily: z.array(
    z.object({
      date: z.string(),
      errored: z.number(),
      rate_limited: z.number(),
      truncated: z.number(),
      unfinished: z.number(),
      ok: z.number(),
    }),
  ),
})
export type CostByOutcomeResponse = z.infer<typeof CostByOutcomeResponseSchema>

export const DecisionLatencyResponseSchema = z.object({
  p50_min: z.number().nullable(),
  p95_min: z.number().nullable(),
  max_min: z.number().nullable(),
  pending_past_p95: z.number(),
  histogram: z.array(z.object({ bucket: z.string(), count: z.number() })),
  low_sample: z.boolean(),
})
export type DecisionLatencyResponse = z.infer<
  typeof DecisionLatencyResponseSchema
>

export const CompactionCliffResponseSchema = z.object({
  sessions: z.array(
    z.object({
      session_id: z.string(),
      title: z.string().nullable(),
      compaction_count: z.number(),
      cost_usd: z.number().nullable(),
      total_tokens: z.number().nullable(),
      tool_count: z.number(),
    }),
  ),
  low_sample: z.boolean(),
})
export type CompactionCliffResponse = z.infer<
  typeof CompactionCliffResponseSchema
>

export const EditMissesResponseSchema = z.object({
  failure_count: z.number(),
  total_edits: z.number(),
  failure_rate: z.number().nullable(),
  low_sample: z.boolean(),
  daily: z.array(
    z.object({
      date: z.string(),
      failure_count: z.number(),
      total_edits: z.number(),
    }),
  ),
  top_sessions: z.array(
    z.object({ session_id: z.string(), failure_count: z.number() }),
  ),
})
export type EditMissesResponse = z.infer<typeof EditMissesResponseSchema>

export const ClaudeSettingsHookCommandSchema = z.object({
  type: z.literal('command'),
  command: z.string(),
})
export type ClaudeSettingsHookCommand = z.infer<
  typeof ClaudeSettingsHookCommandSchema
>

export const ClaudeSettingsHookRuleSchema = z.object({
  matcher: z.string(),
  hooks: z.array(ClaudeSettingsHookCommandSchema),
})
export type ClaudeSettingsHookRule = z.infer<
  typeof ClaudeSettingsHookRuleSchema
>

export const ClaudeSettingsMcpServerSchema = z.object({
  type: z.enum(['stdio', 'sse']),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
})
export type ClaudeSettingsMcpServer = z.infer<
  typeof ClaudeSettingsMcpServerSchema
>

export const ClaudeSettingsBackupSchema = z.object({
  filename: z.string(),
  ts: z.string(),
  size_bytes: z.number(),
})
export type ClaudeSettingsBackup = z.infer<typeof ClaudeSettingsBackupSchema>

const HookRulesSchema = z.array(ClaudeSettingsHookRuleSchema)

export const ClaudeSettingsSchema = z
  .object({
    model: z.string().optional(),
    theme: z.enum(['dark', 'light', 'system']).optional(),
    effortLevel: z.enum(['low', 'medium', 'high', 'xhigh']).optional(),
    alwaysThinkingEnabled: z.boolean().optional(),
    cleanupPeriodDays: z.number().optional(),
    language: z.string().optional(),
    editorMode: z.enum(['normal', 'vim']).optional(),
    viewMode: z.enum(['default', 'verbose', 'focus']).optional(),
    preferredNotifChannel: z.string().optional(),
    autoScrollEnabled: z.boolean().optional(),
    showTurnDuration: z.boolean().optional(),
    showThinkingSummaries: z.boolean().optional(),
    env: z.record(z.string(), z.string()).optional(),
    permissions: z
      .object({
        allow: z.array(z.string()).optional(),
        deny: z.array(z.string()).optional(),
        ask: z.array(z.string()).optional(),
        defaultMode: z.string().optional(),
        additionalDirectories: z.array(z.string()).optional(),
      })
      .optional(),
    hooks: z
      .object({
        PreToolUse: HookRulesSchema.optional(),
        PostToolUse: HookRulesSchema.optional(),
        Notification: HookRulesSchema.optional(),
        Stop: HookRulesSchema.optional(),
        SubagentStop: HookRulesSchema.optional(),
      })
      .optional(),
    attribution: z
      .object({
        commit: z.string().optional(),
        pr: z.string().optional(),
      })
      .optional(),
    mcpServers: z.record(z.string(), ClaudeSettingsMcpServerSchema).optional(),
  })
  .passthrough()
export type ClaudeSettings = z.infer<typeof ClaudeSettingsSchema>

export const ClaudeAccountSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  username: z.string(),
  description: z.string(),
  lastUsed: z.string().nullable(),
  isActive: z.boolean(),
})
export type ClaudeAccount = z.infer<typeof ClaudeAccountSchema>

export const AccountsResponseSchema = z.object({
  accounts: z.array(ClaudeAccountSchema),
  active: z.string().nullable(),
  available: z.boolean(),
})
export type AccountsResponse = z.infer<typeof AccountsResponseSchema>

export const CurrentIdentitySchema = z.object({
  verified: z.boolean(),
  email: z.string().nullable(),
  name: z.string().nullable(),
})
export type CurrentIdentity = z.infer<typeof CurrentIdentitySchema>

export const TerminalConfigSchema = z.object({
  totpEnabled: z.boolean(),
  sessionDurationMinutes: z.number(),
  corsOrigins: z.string(),
})
export type TerminalConfig = z.infer<typeof TerminalConfigSchema>

export const TotpSessionSchema = z.object({
  token: z.string(),
  expiresAt: z.string(),
})
export type TotpSession = z.infer<typeof TotpSessionSchema>

export const ImportAccountBodySchema = z.object({
  id: z.string(),
  identifier: z.string(),
  username: z.string(),
  description: z.string(),
  credentials: z.string(),
})
export type ImportAccountBody = z.infer<typeof ImportAccountBodySchema>

export const WindowQuerySchema = z.union([
  z.object({ range: z.enum(['today', '24h', '7d', '30d']) }),
  z.object({ from: z.string(), to: z.string() }),
])
export type WindowQuery = z.infer<typeof WindowQuerySchema>

export const TokensQuerySchema = z.union([
  z.object({
    range: z.enum(['today', '24h', '7d', '30d']),
    cwd: z.string().optional(),
  }),
  z.object({ from: z.string(), to: z.string(), cwd: z.string().optional() }),
])
export type TokensQuery = z.infer<typeof TokensQuerySchema>

export const TokensSortSchema = z.enum([
  'effective',
  'tokens',
  'cost',
  'started_at',
])
export type TokensSort = z.infer<typeof TokensSortSchema>

export const TokensTimelinePointSchema = z.object({
  ts: z.string(),
  input: z.number(),
  output: z.number(),
  cache_read: z.number(),
  cache_create: z.number(),
  cost_usd: z.number().nullable(),
})
export type TokensTimelinePoint = z.infer<typeof TokensTimelinePointSchema>

export const TokensTimelineResponseSchema = z.object({
  bucket: z.enum(['hour', 'day']),
  points: z.array(TokensTimelinePointSchema),
})
export type TokensTimelineResponse = z.infer<
  typeof TokensTimelineResponseSchema
>

export const TokensSummaryResponseSchema = z.object({
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cache_read_share: z.number().nullable(),
  cost_usd: z.number(),
  peak_burn_rate: z
    .object({
      tok_per_min: z.number(),
      window_minutes: z.number(),
      ts: z.string(),
    })
    .nullable(),
})
export type TokensSummaryResponse = z.infer<typeof TokensSummaryResponseSchema>

export const TokensSessionRowSchema = z.object({
  session_id: z.string(),
  title: z.string().nullable(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  started_at: z.string().nullable(),
})
export type TokensSessionRow = z.infer<typeof TokensSessionRowSchema>

export const TokensSessionsResponseSchema = z.object({
  items: z.array(TokensSessionRowSchema),
  total: z.number(),
})
export type TokensSessionsResponse = z.infer<
  typeof TokensSessionsResponseSchema
>

export const TokensByModelRowSchema = z.object({
  model: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  share: z.number(),
})
export type TokensByModelRow = z.infer<typeof TokensByModelRowSchema>

export const TokensByModelResponseSchema = z.object({
  models: z.array(TokensByModelRowSchema),
})
export type TokensByModelResponse = z.infer<typeof TokensByModelResponseSchema>

export const TokensByProjectRowSchema = z.object({
  cwd: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  share: z.number(),
})
export type TokensByProjectRow = z.infer<typeof TokensByProjectRowSchema>

export const TokensByProjectResponseSchema = z.object({
  projects: z.array(TokensByProjectRowSchema),
})
export type TokensByProjectResponse = z.infer<
  typeof TokensByProjectResponseSchema
>

export const TokensCacheLeverageResponseSchema = z.object({
  bucket: z.enum(['hour', 'day']),
  points: z.array(
    z.object({
      ts: z.string(),
      hit_rate: z.number().nullable(),
      billable: z.number(),
    }),
  ),
  create_spikes: z.array(
    z.object({ ts: z.string(), cache_create_tokens: z.number() }),
  ),
})
export type TokensCacheLeverageResponse = z.infer<
  typeof TokensCacheLeverageResponseSchema
>

export const TokensPromptDistributionResponseSchema = z.object({
  n: z.number(),
  low_sample: z.boolean(),
  p50: z.number().nullable(),
  p95: z.number().nullable(),
  max: z.number().nullable(),
  histogram: z.array(
    z.object({
      bucket_lo: z.number(),
      bucket_hi: z.number(),
      count: z.number(),
    }),
  ),
})
export type TokensPromptDistributionResponse = z.infer<
  typeof TokensPromptDistributionResponseSchema
>

// ---- Projects ----

export const ProjectListItemSchema = z.object({
  hash: z.string(),
  display_cwd: z.string(),
  raw_cwd: z.string().nullable(),
  session_count: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.string().nullable(),
  is_active: z.boolean(),
})
export type ProjectListItem = z.infer<typeof ProjectListItemSchema>

export const ProjectListResponseSchema = z.object({
  projects: z.array(ProjectListItemSchema),
})
export type ProjectListResponse = z.infer<typeof ProjectListResponseSchema>

export const ProjectDetailSchema = z.object({
  hash: z.string(),
  display_cwd: z.string(),
  raw_cwd: z.string().nullable(),
  session_count: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.string().nullable(),
  p95_tool_ms: z.number().nullable(),
})
export type ProjectDetail = z.infer<typeof ProjectDetailSchema>

export const ProjectTimelineDaySchema = z.object({
  date: z.string(),
  errored: z.number(),
  rate_limited: z.number(),
  truncated: z.number(),
  unfinished: z.number(),
  ok: z.number(),
  total: z.number(),
})
export type ProjectTimelineDay = z.infer<typeof ProjectTimelineDaySchema>

export const ProjectTimelineResponseSchema = z.object({
  daily: z.array(ProjectTimelineDaySchema),
})
export type ProjectTimelineResponse = z.infer<
  typeof ProjectTimelineResponseSchema
>

export const ProjectToolRowSchema = z.object({
  tool_name: z.string(),
  call_count: z.number(),
  p95_ms: z.number().nullable(),
  error_rate: z.number(),
})
export type ProjectToolRow = z.infer<typeof ProjectToolRowSchema>

export const ProjectToolsResponseSchema = z.object({
  tools: z.array(ProjectToolRowSchema),
})
export type ProjectToolsResponse = z.infer<typeof ProjectToolsResponseSchema>

export const ProjectModelRowSchema = z.object({
  model: z.string(),
  session_count: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
})
export type ProjectModelRow = z.infer<typeof ProjectModelRowSchema>

export const ProjectModelsResponseSchema = z.object({
  models: z.array(ProjectModelRowSchema),
})
export type ProjectModelsResponse = z.infer<typeof ProjectModelsResponseSchema>

export const ProjectCacheDaySchema = z.object({
  date: z.string(),
  hit_rate: z.number(),
  cache_read: z.number(),
  total_input: z.number(),
})
export type ProjectCacheDay = z.infer<typeof ProjectCacheDaySchema>

export const ProjectCacheResponseSchema = z.object({
  daily: z.array(ProjectCacheDaySchema),
  overall_hit_rate: z.number(),
})
export type ProjectCacheResponse = z.infer<typeof ProjectCacheResponseSchema>

export const ProjectSessionsResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  sessions: z.array(SessionSchema),
})
export type ProjectSessionsResponse = z.infer<
  typeof ProjectSessionsResponseSchema
>

export const ProjectTokenTrendDaySchema = z.object({
  day: z.string(),
  session_count: z.number(),
  avg_tokens: z.number(),
  max_tokens: z.number(),
})
export type ProjectTokenTrendDay = z.infer<typeof ProjectTokenTrendDaySchema>

export const ProjectTokenTrendResponseSchema = z.object({
  daily: z.array(ProjectTokenTrendDaySchema),
  overall: z.object({
    avg_tokens: z.number(),
    max_tokens: z.number(),
  }),
})
export type ProjectTokenTrendResponse = z.infer<
  typeof ProjectTokenTrendResponseSchema
>

export const ProjectToolErrorRowSchema = z.object({
  tool_name: z.string(),
  total_calls: z.number(),
  error_count: z.number(),
  error_rate: z.number(),
})
export type ProjectToolErrorRow = z.infer<typeof ProjectToolErrorRowSchema>

export const ProjectToolErrorsResponseSchema = z.object({
  tools: z.array(ProjectToolErrorRowSchema),
})
export type ProjectToolErrorsResponse = z.infer<
  typeof ProjectToolErrorsResponseSchema
>

export const ProjectSubagentTypeRowSchema = z.object({
  agent_type: z.string(),
  count: z.number(),
  avg_tokens: z.number(),
  total_tokens: z.number(),
})
export type ProjectSubagentTypeRow = z.infer<
  typeof ProjectSubagentTypeRowSchema
>

export const ProjectSubagentsResponseSchema = z.object({
  by_type: z.array(ProjectSubagentTypeRowSchema),
  total_count: z.number(),
  total_tokens: z.number(),
})
export type ProjectSubagentsResponse = z.infer<
  typeof ProjectSubagentsResponseSchema
>

export const ProjectMemoryItemSchema = z.object({
  filename: z.string(),
  name: z.string(),
  description: z.string(),
  type: z.string(),
  enabled: z.boolean(),
})
export type ProjectMemoryItem = z.infer<typeof ProjectMemoryItemSchema>

export const ProjectMemoryDetailSchema = ProjectMemoryItemSchema.extend({
  body: z.string(),
})
export type ProjectMemoryDetail = z.infer<typeof ProjectMemoryDetailSchema>

export const ProjectMemoryListResponseSchema = z.object({
  items: z.array(ProjectMemoryItemSchema),
})
export type ProjectMemoryListResponse = z.infer<
  typeof ProjectMemoryListResponseSchema
>

export const ProjectMemoryAuditSchema = z.object({
  missing: z.array(z.string()),
  extra: z.array(z.string()),
  ok: z.boolean(),
})
export type ProjectMemoryAudit = z.infer<typeof ProjectMemoryAuditSchema>
