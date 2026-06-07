import type { RangePreset } from '@magpie/core'

export {
  type SignalLabelJudgment,
  SignalLabelJudgmentSchema,
} from '@magpie/core'

/**
 * Re-exported from `@magpie/core` so dashboard components import the range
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

/**
 * Coerce the (possibly `'all'`) page range to a {@link StandardRange} for the
 * token-query + day-count seams that can't express `'all'`. `'all'` maps to
 * `'30d'` as the widest bounded window. At runtime the global pages never set
 * `'all'`, so this only fires as a type-safe floor (e.g. a token card placed on
 * an `'all'`-range page).
 *
 * Why this exists: the unified `PageInputs.range` is now a {@link RangePreset}
 * (it can be `'all'`, because the project-detail page's range vocabulary
 * includes it), but the token-query / window Zod enums in `@magpie/core`
 * deliberately exclude `'all'`, and `RANGE_DAYS` is keyed by
 * {@link StandardRange}. This is the single narrowing seam between the two.
 */
export function toStandardRange(range: RangePreset): StandardRange {
  return range === 'all' ? '30d' : range
}

export type {
  AgentFanoutResponse,
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  DecisionLatencyResponse,
  EditMissesResponse,
  ObsByProjectResponse,
  ObsByProjectRow,
  Subagent,
  Tag,
  TokenUsageDay,
  TokenUsageResponse,
  ToolLatency,
  ToolSequencesResponse,
} from '@magpie/core'
export {
  AgentFanoutResponseSchema,
  AttentionIssueSchema,
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  CompactionCliffResponseSchema,
  CostByOutcomeResponseSchema,
  DecisionLatencyResponseSchema,
  EditMissesResponseSchema,
  ObsByProjectResponseSchema,
  ObsByProjectRowSchema,
  SubagentSchema,
  TagSchema,
  TokenUsageDaySchema,
  TokenUsageResponseSchema,
  ToolLatencySchema,
  ToolSequencesResponseSchema,
} from '@magpie/core'

export {
  type HealthResponse,
  HealthResponseSchema,
  type SystemHealth,
  SystemHealthSchema,
} from '@magpie/core'

export { type Summary, SummarySchema } from '@magpie/core'

// Operational config (issue #339) — refresh-interval buckets, server task
// cadences, and the Anthropic rate cap. The dashboard renders the editor and
// falls back to the bucket defaults while the config query loads; both live in
// core so the editor and the server enforcement share one vocabulary.
export {
  ANTHROPIC_RATE_DEFAULT_PER_MIN,
  ANTHROPIC_RATE_MAX_PER_MIN,
  ANTHROPIC_RATE_MIN_PER_MIN,
  ANTHROPIC_USAGE_CACHE_TTL_DEFAULT_MS,
  INTERVAL_MAX_MS,
  INTERVAL_MIN_MS,
  type OpsConfig,
  type OpsConfigBody,
  OpsConfigBodySchema,
  OpsConfigSchema,
  type RefreshBucket,
  REFRESH_BUCKET_DEFAULTS_MS,
  REFRESH_BUCKETS,
  type ServerTaskKey,
  SERVER_TASK_DEFAULTS_MS,
  SERVER_TASK_KEYS,
} from '@magpie/core'

// SessionsResponse, SessionDetailResponse, OutcomeDay live in @magpie/core
// (`core/schemas/session.ts`) — the response envelopes are shared with the
// server's createRoute responses so the dashboard parses against the exact
// contract the server documents. Re-exported below.
export {
  type OutcomeDay,
  OutcomeDaySchema,
  type SessionDetailResponse,
  SessionDetailResponseSchema,
  type SessionOutcomesResponse,
  SessionOutcomesResponseSchema,
  type SessionsResponse,
  SessionsResponseSchema,
} from '@magpie/core'

export {
  type FieldNotesBlock,
  FieldNotesBlockSchema,
  type FieldNotesEntry,
  FieldNotesEntrySchema,
  type FieldNotesEntrySummary,
  FieldNotesEntrySummarySchema,
  type FieldNotesLinkTier,
  FieldNotesLinkTierSchema,
  type FieldNotesSessionLink,
  FieldNotesSessionLinkSchema,
} from '@magpie/core'

export {
  type SessionEvent,
  SessionEventSchema,
  type SessionTimeline,
  SessionTimelineSchema,
  type TimelineEvent,
  TimelineEventSchema,
} from '@magpie/core'

export {
  type ProductivityDailyRow,
  ProductivityDailyRowSchema,
  type ProductivityResponse,
  ProductivityResponseSchema,
  type ProductivityTotals,
  ProductivityTotalsSchema,
} from '@magpie/core'

// HookActivity + EditDecisions response contracts live in @magpie/core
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
} from '@magpie/core'

export {
  type ApiErrorRow,
  ApiErrorRowSchema,
  type OtelEvent,
  OtelEventSchema,
  type PressureData,
  PressureDataSchema,
} from '@magpie/core'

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
} from '@magpie/core'

/**
 * Schema for the contents of `~/.claude/settings.json` (the Claude Code
 * settings file the dashboard's Config page edits). Field-by-field
 * mirror of Claude Code's accepted top-level keys; uses
 * `.passthrough()` so the dashboard never drops a setting it doesn't
 * yet know about during a round-trip read/write.
 */
export { type ClaudeSettings, ClaudeSettingsSchema } from '@magpie/core'

export {
  type AccountsResponse,
  AccountsResponseSchema,
  type ClaudeAccount,
  ClaudeAccountSchema,
  type CurrentIdentity,
  CurrentIdentitySchema,
  type UsageLimits,
  UsageLimitsSchema,
} from '@magpie/core'

export {
  type TerminalConfigBody,
  TerminalConfigBodySchema,
  type TerminalConfigResponse,
  TerminalConfigResponseSchema,
} from '@magpie/core'

export {
  type TerminalAuthMode,
  TerminalAuthModeSchema,
  type TotpSession,
  TotpSessionSchema,
} from '@magpie/core'

/** Single project entry returned by `/api/sessions/projects/list`. */
export {
  type TerminalProjectListItem,
  TerminalProjectListItemSchema,
  type TerminalProjectsList,
  TerminalProjectsListSchema,
} from '@magpie/core'

export {
  type ImportAccountBody,
  ImportAccountBodySchema,
} from '@magpie/core'

// Server-persisted user dashboard pages (#338 Slice 3+4). The dynamic
// /pages/$pageId route, the pages index, and the sidebar nav consume these.
export {
  type DashboardPageMeta,
  DashboardPageMetaSchema,
  type DashboardPageResponse,
  DashboardPageResponseSchema,
  type DashboardPagesListResponse,
  DashboardPagesListResponseSchema,
  type PageDefaults,
  PageDefaultsSchema,
  type PageManifestEntry,
  PageManifestEntrySchema,
} from '@magpie/core'

// Layout templates (#338 Slice 5). The save-as-template + new-page-from-template
// flows consume these.
export {
  type PageTemplateMeta,
  PageTemplateMetaSchema,
  type PageTemplateResponse,
  PageTemplateResponseSchema,
  type PageTemplatesListResponse,
  PageTemplatesListResponseSchema,
} from '@magpie/core'

// WindowQuerySchema + TokensQuerySchema canonical home is
// `@magpie/core/schemas/tokens` per `feedback_schemas_live_in_core` — both
// re-exported here so existing dashboard imports stay unbroken while the
// schema lives in exactly one place.
export {
  type TokensQuery,
  TokensQuerySchema,
  type WindowQuery,
  WindowQuerySchema,
} from '@magpie/core'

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
} from '@magpie/core'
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
} from '@magpie/core'

// ---- Projects ----
// All project response/row schemas live in `@magpie/core/schemas/projects.ts`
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
} from '@magpie/core'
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
} from '@magpie/core'

export {
  type LoggingConfig,
  LoggingConfigSchema,
} from '@magpie/core'

export {
  StruggleEvidenceSchema,
  type SessionSignalsResponse,
  SessionSignalsResponseSchema,
  type SignalFire,
  SignalFireSchema,
  type SignalLabel,
  SignalLabelSchema,
  type TriageResponse,
  TriageResponseSchema,
  type TriageSession,
  TriageSessionSchema,
} from '@magpie/core'

export {
  type ClaudeStatus,
  ClaudeStatusComponentSchema,
  ClaudeStatusSchema,
} from '@magpie/core'
