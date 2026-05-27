import { type RangePreset, SignalLabelJudgmentSchema } from '@helios/core'

export {
  type SignalLabelJudgment,
  SignalLabelJudgmentSchema,
} from '@helios/core'

import { z } from 'zod'

/**
 * Re-exported from `@helios/core` so dashboard components import the range
 * vocabulary from the schema hub alongside the rest of their types. The
 * canonical list is {@link RangePreset} in core.
 */
export type { RangePreset }

/**
 * The standard dashboard range-selector vocabulary: the full core
 * {@link RangePreset} universe minus `'all'` (the unbounded option only a few
 * history-oriented tiles offer). Most range pickers accept exactly this set;
 * deriving it from the core type means a change to the preset vocabulary
 * propagates here instead of drifting across ~26 component-local unions, which
 * is exactly how `'24h'` and `'all'` previously fell out of sync with core.
 */
export type StandardRange = Exclude<RangePreset, 'all'>

export type {
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  DecisionLatencyResponse,
  EditMissesResponse,
  Subagent,
  Tag,
  TokenUsageDay,
  TokenUsageResponse,
  ToolLatency,
  ToolSequencesResponse,
} from '@helios/core'
export {
  AttentionIssueSchema,
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  CompactionCliffResponseSchema,
  CostByOutcomeResponseSchema,
  DecisionLatencyResponseSchema,
  EditMissesResponseSchema,
  SubagentSchema,
  TagSchema,
  TokenUsageDaySchema,
  TokenUsageResponseSchema,
  ToolLatencySchema,
  ToolSequencesResponseSchema,
} from '@helios/core'

export {
  type HealthResponse,
  HealthResponseSchema,
  type SystemHealth,
  SystemHealthSchema,
} from '@helios/core'

export { type Summary, SummarySchema } from '@helios/core'

// SessionsResponse, SessionDetailResponse, OutcomeDay live in @helios/core
// (`core/schemas/session.ts`) — the response envelopes are shared with the
// server's createRoute responses so the dashboard parses against the exact
// contract the server documents. Re-exported below.
export {
  type OutcomeDay,
  OutcomeDaySchema,
  type SessionDetailResponse,
  SessionDetailResponseSchema,
  type SessionsResponse,
  SessionsResponseSchema,
} from '@helios/core'

export {
  type DiaryBlock,
  DiaryBlockSchema,
  type DiaryEntry,
  DiaryEntrySchema,
  type DiaryEntrySummary,
  DiaryEntrySummarySchema,
  type DiaryLinkTier,
  DiaryLinkTierSchema,
  type DiarySessionLink,
  DiarySessionLinkSchema,
} from '@helios/core'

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

/**
 * One row of a session's parsed JSONL stream. `.passthrough()` lets the
 * schema accept unknown fields the server may add — the wire format
 * evolves faster than the dashboard's typed surface and we'd rather
 * forward extra metadata to consumers than drop it on parse.
 */
export const SessionEventSchema = z
  .object({
    uuid: z.string().optional(),
    parentUuid: z.string().nullable().optional(),
    parentToolUseId: z.string().nullable().optional(),
    type: z.string(),
    timestamp: z.iso.datetime().optional(),
    ts_ms: z.number().optional(),
    forkedFrom: z
      .object({ sessionId: z.string(), messageUuid: z.string() })
      .nullable()
      .optional(),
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

export {
  type ProductivityDailyRow,
  ProductivityDailyRowSchema,
  type ProductivityResponse,
  ProductivityResponseSchema,
  type ProductivityTotals,
  ProductivityTotalsSchema,
} from '@helios/core'

// HookActivity + EditDecisions response contracts live in @helios/core
// (`core/schemas/observability.ts`) — server tightened from
// `z.record(z.string(), z.unknown())` to the strict row schemas; dashboard
// re-exports below.
export {
  type EditDecisionsByToolRow,
  EditDecisionsByToolRowSchema,
  type EditDecisionsResponse,
  EditDecisionsResponseSchema,
  type HookActivityResponse,
  HookActivityResponseSchema,
  type HookActivityRow,
  HookActivityRowSchema,
} from '@helios/core'

/** Recent API-error row surfaced inside the pressure response. */
export const ApiErrorRowSchema = z.object({
  event_name: z.string(),
  error_message: z.string().nullable(),
  timestamp: z.iso.datetime(),
  attempt_count: z.number().nullable(),
  tool_name: z.string().nullable(),
  status_code: z.string().nullable(),
  model: z.string().nullable(),
  speed: z.string().nullable(),
  session_id: z.string().nullable(),
})
export type ApiErrorRow = z.infer<typeof ApiErrorRowSchema>

/** Response of `/api/system/pressure`. */
export const PressureDataSchema = z.object({
  retry_exhaustion_count: z.number(),
  retry_threshold: z.number(),
  compaction_count: z.number(),
  recent_api_errors: z.array(ApiErrorRowSchema),
})
export type PressureData = z.infer<typeof PressureDataSchema>

export const OtelEventSchema = z.object({
  id: z.number(),
  event_name: z.string(),
  session_id: z.string().nullable(),
  tool_name: z.string().nullable(),
  timestamp: z.iso.datetime(),
  mcp_server_name: z.string().nullable(),
  mcp_tool_name: z.string().nullable(),
  error_message: z.string().nullable(),
  cwd: z.string().nullable().optional(),
})
export type OtelEvent = z.infer<typeof OtelEventSchema>

export {
  type ClaudeSettingsBackup,
  ClaudeSettingsBackupSchema,
  type ClaudeSettingsHookCommand,
  ClaudeSettingsHookCommandSchema,
  type ClaudeSettingsHookRule,
  ClaudeSettingsHookRuleSchema,
  type ClaudeSettingsMcpServer,
  ClaudeSettingsMcpServerSchema,
  type ClaudeSettingsSshConfig,
  ClaudeSettingsSshConfigSchema,
} from '@helios/core'

/**
 * Schema for the contents of `~/.claude/settings.json` (the Claude Code
 * settings file the dashboard's Config page edits). Field-by-field
 * mirror of Claude Code's accepted top-level keys; uses
 * `.passthrough()` so the dashboard never drops a setting it doesn't
 * yet know about during a round-trip read/write.
 */
export { type ClaudeSettings, ClaudeSettingsSchema } from '@helios/core'

export {
  type AccountsResponse,
  AccountsResponseSchema,
  type ClaudeAccount,
  ClaudeAccountSchema,
  type CurrentIdentity,
  CurrentIdentitySchema,
  type UsageLimits,
  UsageLimitsSchema,
} from '@helios/core'

export {
  type TerminalConfigBody,
  TerminalConfigBodySchema,
  type TerminalConfigResponse,
  TerminalConfigResponseSchema,
} from '@helios/core'

export {
  type TerminalAuthMode,
  TerminalAuthModeSchema,
  type TotpSession,
  TotpSessionSchema,
} from '@helios/core'

/** Single project entry returned by `/api/sessions/projects/list`. */
export {
  type TerminalProjectListItem,
  TerminalProjectListItemSchema,
  type TerminalProjectsList,
  TerminalProjectsListSchema,
} from '@helios/core'

export {
  type ImportAccountBody,
  ImportAccountBodySchema,
} from '@helios/core'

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

export type {
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectResponse,
  TokensByProjectRow,
  TokensByToolResponse,
  TokensByToolRow,
  TokensCacheLeverageResponse,
  TokensPromptDistributionResponse,
  TokensSessionRow,
  TokensSessionsResponse,
  TokensSort,
  TokensSummaryResponse,
  TokensTimelinePoint,
  TokensTimelineResponse,
} from '@helios/core'
export {
  TokensByModelResponseSchema,
  TokensByModelRowSchema,
  TokensByProjectResponseSchema,
  TokensByProjectRowSchema,
  TokensByToolResponseSchema,
  TokensByToolRowSchema,
  TokensCacheLeverageResponseSchema,
  TokensPromptDistributionResponseSchema,
  TokensSessionRowSchema,
  TokensSessionsResponseSchema,
  TokensSortSchema,
  TokensSummaryResponseSchema,
  TokensTimelinePointSchema,
  TokensTimelineResponseSchema,
} from '@helios/core'

// ---- Projects ----
// All project response/row schemas live in `@helios/core/schemas/projects.ts`
// alongside the server-internal query-row schemas, so both sides reference
// the same API contract. Re-exported here for dashboard import ergonomics.

export type {
  ProjectCacheDay,
  ProjectCacheResponse,
  ProjectDetail,
  ProjectListItem,
  ProjectListResponse,
  ProjectMemoryAudit,
  ProjectMemoryDetail,
  ProjectMemoryItem,
  ProjectMemoryListResponse,
  ProjectModelRow,
  ProjectModelsResponse,
  ProjectSessionsResponse,
  ProjectSubagentTypeRow,
  ProjectSubagentsResponse,
  ProjectTimelineDay,
  ProjectTimelineResponse,
  ProjectTokenTrendDay,
  ProjectTokenTrendResponse,
  ProjectToolErrorRow,
  ProjectToolErrorsResponse,
  ProjectToolRow,
  ProjectToolsResponse,
} from '@helios/core'
export {
  ProjectCacheDaySchema,
  ProjectCacheResponseSchema,
  ProjectDetailSchema,
  ProjectListItemSchema,
  ProjectListResponseSchema,
  ProjectMemoryAuditSchema,
  ProjectMemoryDetailSchema,
  ProjectMemoryItemSchema,
  ProjectMemoryListResponseSchema,
  ProjectModelRowSchema,
  ProjectModelsResponseSchema,
  ProjectSessionsResponseSchema,
  ProjectSubagentTypeRowSchema,
  ProjectSubagentsResponseSchema,
  ProjectTimelineDaySchema,
  ProjectTimelineResponseSchema,
  ProjectTokenTrendDaySchema,
  ProjectTokenTrendResponseSchema,
  ProjectToolErrorRowSchema,
  ProjectToolErrorsResponseSchema,
  ProjectToolRowSchema,
  ProjectToolsResponseSchema,
} from '@helios/core'

export {
  type LoggingConfig,
  LoggingConfigSchema,
} from '@helios/core'

export const SignalLabelSchema = z.object({
  session_id: z.string(),
  signal_kind: z.string(),
  anchor_uuid: z.string(),
  judgment: SignalLabelJudgmentSchema,
  judged_at: z.iso.datetime(),
  notes: z.string().nullable(),
})
export type SignalLabel = z.infer<typeof SignalLabelSchema>

/**
 * Discriminated union mirroring `StruggleEvidence` from `@helios/core`.
 * Kept as a Zod schema in the dashboard so the API boundary validates the
 * shape at runtime — consumers can pass `fire.evidence` to
 * `summarizeEvidence` without an unchecked `as StruggleEvidence` cast.
 *
 * If a new evidence variant is added in core, this union must grow to
 * match or the API parse will reject the unknown kind.
 */
export const StruggleEvidenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('duplicate-tool'),
    toolName: z.string(),
    inputHash: z.string(),
    calls: z.number(),
  }),
  z.object({
    kind: z.literal('output-collapse'),
    consecutiveTurns: z.number(),
    lastOutputTokens: z.number(),
  }),
  z.object({
    kind: z.literal('stderr-retry'),
    toolName: z.string(),
    retriesWithinWindow: z.number(),
  }),
  z.object({
    kind: z.literal('thinking-spike'),
    spikeBytes: z.number(),
    baselineBytes: z.number(),
  }),
  z.object({
    kind: z.literal('time-gap'),
    toolName: z.string().nullable(),
    gapSeconds: z.number(),
  }),
  z.object({
    kind: z.literal('plan-mode-no-exit'),
    unresolvedEntries: z.number(),
  }),
  z.object({
    kind: z.literal('task-reminder'),
    fires: z.number(),
  }),
  z.object({
    kind: z.literal('rare-command'),
    families: z.array(z.string()),
    matches: z.number(),
    examples: z.array(z.string()),
  }),
])

/**
 * A single struggle-signal fire with its evidence and any operator-supplied
 * label. Returned by `GET /api/triage/sessions/:id/signals`.
 */
export const SignalFireSchema = z.object({
  kind: z.string(),
  anchor_uuid: z.string(),
  evidence: StruggleEvidenceSchema,
  ts_ms: z.number().nullable(),
  judgment: SignalLabelJudgmentSchema.nullable(),
})
export type SignalFire = z.infer<typeof SignalFireSchema>

export const SessionSignalsResponseSchema = z.object({
  session_id: z.string(),
  signals: z.array(SignalFireSchema),
})
export type SessionSignalsResponse = z.infer<
  typeof SessionSignalsResponseSchema
>

export const TriageSessionSchema = z.object({
  session_id: z.string(),
  cwd: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  score: z.number(),
  score_per_hour: z.number(),
  by_kind: z.object({
    'duplicate-tool': z.number(),
    'output-collapse': z.number(),
    'stderr-retry': z.number(),
    'thinking-spike': z.number(),
    'time-gap': z.number(),
    'plan-mode-no-exit': z.number(),
    'task-reminder': z.number(),
    'rare-command': z.number(),
  }),
})
export type TriageSession = z.infer<typeof TriageSessionSchema>

export const TriageResponseSchema = z.object({
  sessions: z.array(TriageSessionSchema),
  scanned: z.number(),
})
export type TriageResponse = z.infer<typeof TriageResponseSchema>

export {
  type ClaudeStatus,
  ClaudeStatusComponentSchema,
  ClaudeStatusSchema,
} from '@helios/core'
