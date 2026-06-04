// Logger

export type { BoundLogger, LoggerAdapter } from './logger/index'
export {
  createLogger,
  PinoAdapter,
  setDefaultAdapter,
} from './logger/index'
export type {
  ApiError,
  OkResponse,
  RangePreset,
  RangeQueryInput,
  UuidParamInput,
} from './schemas/common'
// Schemas — common API primitives
export {
  ErrorSchema,
  OkSchema,
  RANGE_PRESETS,
  RangePresetSchema,
  RangeQuery,
  UuidParam,
} from './schemas/common'
export type {
  McpServer,
  McpServersResponse,
  McpTool,
  McpToolsResponse,
} from './schemas/mcp'
// Schemas — MCP
export {
  McpServerSchema,
  McpServersResponseSchema,
  McpToolSchema,
  McpToolsResponseSchema,
} from './schemas/mcp'
// Schemas — observability route response shapes
export type {
  AgentFanoutResponse,
  ApiErrorRow,
  AttentionIssue,
  CacheRegressionResponse,
  CacheResponse,
  CompactionCliffResponse,
  CostByOutcomeResponse,
  DecisionLatencyResponse,
  EditDecisionsByToolRow,
  EditDecisionsResponse,
  EditMissesResponse,
  HookActivityResponse,
  HookActivityRow,
  ObsByProjectResponse,
  ObsByProjectRow,
  OtelEvent,
  PressureData,
  TokenUsageDay,
  TokenUsageResponse,
  ToolLatency,
  ToolLatencyResponse,
  ToolSequencesResponse,
} from './schemas/observability'
export {
  AgentFanoutResponseSchema,
  AgentFanoutRowSchema,
  ApiErrorRowSchema,
  OtelEventSchema,
  PressureDataSchema,
  AttentionIssueSchema,
  CacheRegressionResponseSchema,
  CacheResponseSchema,
  CacheTrendRowSchema,
  CompactionCliffResponseSchema,
  CompactionCliffRowSchema,
  CostByOutcomeDailyRowSchema,
  CostByOutcomeResponseSchema,
  CostUsdRowSchema,
  DecisionLatencyResponseSchema,
  EditDecisionRowSchema,
  EditDecisionsByToolRowSchema,
  EditDecisionsResponseSchema,
  EditMissesDailyRowSchema,
  EditMissesResponseSchema,
  EditMissesSessionRowSchema,
  EditMissesTotalsRowSchema,
  FiresRowSchema,
  HookActivityResponseSchema,
  HookActivityRowSchema,
  LatencyRowSchema,
  MetricDailyRowSchema,
  MetricSumRowSchema,
  ObsByProjectResponseSchema,
  ObsByProjectRowSchema,
  OutcomeBucketRowSchema,
  PendingCountRowSchema,
  StaleSessionRowSchema,
  TokenUsageDaySchema,
  TokenUsageResponseSchema,
  ToolLatencyResponseSchema,
  ToolLatencySchema,
  ToolSeqRowSchema,
  ToolSequencesResponseSchema,
} from './schemas/observability'
// Schemas — projects route + tool-latency query rows + API contracts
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
  ProjectSessionRow,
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
} from './schemas/projects'
export {
  CacheDayRowSchema,
  DailyOutcomeRowSchema,
  DurationRowSchema,
  KpiRowSchema,
  ModelRowSchema,
  ProjectCacheDaySchema,
  ProjectCacheResponseSchema,
  ProjectCwdRowSchema,
  ProjectDetailSchema,
  ProjectListItemSchema,
  ProjectListResponseSchema,
  ProjectListRowSchema,
  ProjectMemoryAuditSchema,
  ProjectMemoryDetailSchema,
  ProjectMemoryItemSchema,
  ProjectMemoryListResponseSchema,
  ProjectModelRowSchema,
  ProjectModelsResponseSchema,
  ProjectSessionRowSchema,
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
  SubagentTypeRowSchema,
  TokenTrendRowSchema,
  ToolAggregateRowSchema,
  ToolDurationRowSchema,
  ToolErrorRowSchema,
} from './schemas/projects'
export type {
  ForkedFrom,
  LiveSession,
  LiveSessionsResponse,
  OutcomeDay,
  RenameSession,
  Session,
  SessionBranch,
  SessionBranchRow,
  SessionByIdRow,
  SessionCwdRow,
  SessionDescendantRow,
  SessionDetailResponse,
  SessionDetailRow,
  SessionFieldNotesRow,
  SessionExistsRow,
  SessionForkInfo,
  SessionGitBranch,
  SessionGitBranchQueryRow,
  SessionLineageSummary,
  SessionPr,
  SessionPrQueryRow,
  SessionOutcomesResponse,
  SessionEvent,
  SessionProjectionRow,
  SessionProjectRow,
  SessionsResponse,
  SessionTimeline,
  SessionTimelineWindowRow,
  SessionTimespanRow,
  Subagent,
  SubagentRow,
  SubagentSummaryRow,
  TimelineEvent,
  ToolCall,
} from './schemas/session'
// Schemas — session
export {
  ForkedFromSchema,
  LiveSessionSchema,
  LiveSessionsResponseSchema,
  OutcomeDaySchema,
  RenameSessionBody,
  SessionBranchRowSchema,
  SessionBranchSchema,
  SessionByIdRowSchema,
  SessionCwdRowSchema,
  SessionDescendantRowSchema,
  SessionDetailResponseSchema,
  SessionDetailRowSchema,
  SessionFieldNotesRowSchema,
  SessionExistsRowSchema,
  SessionForkInfoSchema,
  SessionGitBranchQueryRowSchema,
  SessionGitBranchSchema,
  SessionLineageSummarySchema,
  SessionEventSchema,
  SessionOutcomesResponseSchema,
  SessionPrQueryRowSchema,
  SessionPrSchema,
  SessionProjectionRowSchema,
  SessionProjectRowSchema,
  SessionSchema,
  SessionsResponseSchema,
  SessionTimelineSchema,
  SessionTimelineWindowRowSchema,
  SessionTimespanRowSchema,
  SubagentRowSchema,
  SubagentSchema,
  SubagentSummaryRowSchema,
  TimelineEventSchema,
  ToolCallSchema,
} from './schemas/session'
export type { CreateTag, PatchTag, Tag, TagsResponse } from './schemas/tag'
// Schemas — tag
export {
  CreateTagBody,
  PatchTagBody,
  TagSchema,
  TagsResponseSchema,
} from './schemas/tag'
export type { Skill, SkillsResponse } from './schemas/skill'
// Schemas — skill
export { SkillSchema, SkillsResponseSchema } from './schemas/skill'
// Schemas — health
export type { HealthResponse, SystemHealth } from './schemas/health'
export { HealthResponseSchema, SystemHealthSchema } from './schemas/health'
// Schemas — status
export type { ClaudeStatus, ClaudeStatusComponent } from './schemas/status'
export {
  ClaudeStatusComponentSchema,
  ClaudeStatusSchema,
} from './schemas/status'
// Schemas — field notes
export type {
  FieldNotesBlock,
  FieldNotesEntry,
  FieldNotesEntrySummary,
  FieldNotesLinkTier,
  FieldNotesSessionLink,
} from './schemas/field-notes'
export {
  FieldNotesBlockSchema,
  FieldNotesEntrySchema,
  FieldNotesEntrySummarySchema,
  FieldNotesLinkTierSchema,
  FieldNotesSessionLinkSchema,
} from './schemas/field-notes'
// Schemas — activity
export type {
  ProductivityDailyRow,
  ProductivityResponse,
  ProductivityTotals,
} from './schemas/activity'
export {
  ProductivityDailyRowSchema,
  ProductivityResponseSchema,
  ProductivityTotalsSchema,
} from './schemas/activity'
// Schemas — cc-settings
export type {
  ClaudeSettings,
  ClaudeSettingsBackup,
  ClaudeSettingsHookCommand,
  ClaudeSettingsHookRule,
  ClaudeSettingsMcpServer,
  ClaudeSettingsSshConfig,
} from './schemas/cc-settings'
export {
  ClaudeSettingsBackupSchema,
  ClaudeSettingsHookCommandSchema,
  ClaudeSettingsHookRuleSchema,
  ClaudeSettingsMcpServerSchema,
  ClaudeSettingsSchema,
  ClaudeSettingsSshConfigSchema,
} from './schemas/cc-settings'
// Schemas — accounts
export type {
  AccountsResponse,
  AccountTimelineEntry,
  AccountTimelineResponse,
  ClaudeAccount,
  CurrentIdentity,
  ImportAccountBody,
  UsageHistoryPoint,
  UsageHistoryResponse,
  UsageLimitItem,
  UsageLimits,
  UsageStatus,
} from './schemas/accounts'
export {
  AccountsResponseSchema,
  AccountTimelineEntrySchema,
  AccountTimelineResponseSchema,
  ClaudeAccountSchema,
  CurrentIdentitySchema,
  ImportAccountBodySchema,
  UsageHistoryPointSchema,
  UsageHistoryResponseSchema,
  UsageLimitItemSchema,
  UsageLimitsSchema,
  UsageStatusSchema,
} from './schemas/accounts'
// Schemas — logging
export type { LoggingConfig, LoggingConfigBody } from './schemas/logging'
export { LoggingConfigBodySchema, LoggingConfigSchema } from './schemas/logging'
// Schemas — operational config (refresh intervals, task cadences, Anthropic rate cap)
export type {
  OpsConfig,
  OpsConfigBody,
  RefreshBucket,
  ServerTaskKey,
} from './schemas/ops-config'
export {
  ANTHROPIC_RATE_DEFAULT_PER_MIN,
  ANTHROPIC_RATE_MAX_PER_MIN,
  ANTHROPIC_RATE_MIN_PER_MIN,
  ANTHROPIC_USAGE_CACHE_TTL_DEFAULT_MS,
  INTERVAL_MAX_MS,
  INTERVAL_MIN_MS,
  OpsConfigBodySchema,
  OpsConfigSchema,
  REFRESH_BUCKET_DEFAULTS_MS,
  REFRESH_BUCKETS,
  SERVER_TASK_DEFAULTS_MS,
  SERVER_TASK_KEYS,
} from './schemas/ops-config'
// Schemas — summary
export type { Summary } from './schemas/summary'
export { SummarySchema } from './schemas/summary'
// Schemas — terminal
export type {
  TerminalAuthMode,
  TerminalConfigBody,
  TerminalConfigResponse,
  TerminalProjectListItem,
  TerminalProjectsList,
  TotpSession,
} from './schemas/terminal'
export {
  TerminalAuthModeSchema,
  TerminalConfigBodySchema,
  TerminalConfigResponseSchema,
  TerminalProjectListItemSchema,
  TerminalProjectsListSchema,
  TotpSessionSchema,
} from './schemas/terminal'
export type {
  Answer,
  CreateSchedule,
  CreateTask,
  Decision,
  InboxMessage,
  PatchSchedule,
  Schedule,
  Task,
} from './schemas/task'
// Schemas — tasks / schedules / decisions / inbox
export {
  AnswerBody,
  CreateScheduleBody,
  CreateTaskBody,
  DecisionSchema,
  InboxMessageSchema,
  PatchScheduleBody,
  ScheduleSchema,
  TaskSchema,
} from './schemas/task'

// Schemas — tokens route response shapes
export type {
  TokensByModelQueryRow,
  TokensByModelResponse,
  TokensByModelRow,
  TokensByProjectQueryRow,
  TokensByProjectResponse,
  TokensByProjectRow,
  TokensByToolQueryRow,
  TokensByToolResponse,
  TokensByToolRow,
  TokensCacheLeverageResponse,
  TokensPeakBurnRow,
  TokensPromptDistributionResponse,
  TokensPromptLengthRow,
  TokensSessionRow,
  TokensSessionsResponse,
  TokensSort,
  TokensQuery,
  TokensSummaryResponse,
  TokensTimelinePoint,
  TokensTimelineResponse,
  TokensToolValueRow,
  WindowQuery,
} from './schemas/tokens'
export {
  TokensByModelQueryRowSchema,
  TokensByModelResponseSchema,
  TokensByModelRowSchema,
  TokensByProjectQueryRowSchema,
  TokensByProjectResponseSchema,
  TokensByProjectRowSchema,
  TokensByToolQueryRowSchema,
  TokensByToolResponseSchema,
  TokensByToolRowSchema,
  TokensCacheLeverageResponseSchema,
  TokensPeakBurnRowSchema,
  TokensPromptDistributionResponseSchema,
  TokensPromptLengthRowSchema,
  TokensQuerySchema,
  TokensSessionRowSchema,
  TokensSessionsResponseSchema,
  TokensSortSchema,
  TokensSummaryResponseSchema,
  TokensTimelinePointSchema,
  TokensTimelineResponseSchema,
  TokensToolValueRowSchema,
  WindowQuerySchema,
} from './schemas/tokens'

// Utils
export { nextFireAt, parseCron } from './utils/cron'
export { errorMessage } from './utils/errors'
export { localDayString, nowIso } from './utils/time'
export { randomUUIDv7 } from './utils/uuid'

// Filesystem facade — server-only. Import via the sub-path:
//
//   import { readFile, writeFile, exists } from '@magpie/core/fs'
//
// NOT re-exported from this main entry: the facade imports `Bun.Glob`
// and `node:fs/promises.mkdir`, which would land in the dashboard
// bundle if exposed here (tree-shaking doesn't reliably drop them).
// See `packages/core/src/fs/index.ts` for the full API + rationale.

// DB row schemas — storage shape, per-table. Source of truth for CREATE TABLE
// DDL (via `zqlite.zodToSqliteDDL`) and for `defineQuery` result typing in
// server code. API-shape domain schemas (e.g. `SessionSchema`, `TaskSchema`)
// derive from these — see #101.

// accounts (db table) — SQLite catalog replacing claude-switch's accounts.json
export type { AccountRow } from './db/tables/accounts'
export {
  AccountRowInsertSchema,
  AccountRowSchema,
  AccountRowUpdateSchema,
  CREATE_ACCOUNTS_DDL,
} from './db/tables/accounts'

// account_switches (db table) — append-only log driving per-turn attribution
export type { AccountSwitchRow } from './db/tables/account-switches'
export {
  ACCOUNT_SWITCHES_INDEX_DDL,
  AccountSwitchRowInsertSchema,
  AccountSwitchRowSchema,
  CREATE_ACCOUNT_SWITCHES_DDL,
} from './db/tables/account-switches'

// account_usage_snapshots (db table) — per-account usage time series
export type { AccountUsageSnapshotRow } from './db/tables/account-usage-snapshots'
export {
  ACCOUNT_USAGE_SNAPSHOTS_INDEX_DDL,
  AccountUsageSnapshotRowInsertSchema,
  AccountUsageSnapshotRowSchema,
  CREATE_ACCOUNT_USAGE_SNAPSHOTS_DDL,
} from './db/tables/account-usage-snapshots'

// MCP
export type { McpSchemaRow, McpStatRow } from './db/tables/mcp'
export {
  CREATE_MCP_SCHEMAS_DDL,
  CREATE_MCP_STATS_DDL,
  McpSchemaRowInsertSchema,
  McpSchemaRowSchema,
  McpSchemaRowUpdateSchema,
  McpStatRowInsertSchema,
  McpStatRowSchema,
  McpStatRowUpdateSchema,
} from './db/tables/mcp'

// ops_decisions
export type { OpsDecisionRow } from './db/tables/ops-decisions'
export {
  CREATE_OPS_DECISIONS_DDL,
  OPS_DECISIONS_INDEX_DDL,
  OpsDecisionRowInsertSchema,
  OpsDecisionRowSchema,
  OpsDecisionRowUpdateSchema,
} from './db/tables/ops-decisions'

// ops_inbox
export type { OpsInboxRow } from './db/tables/ops-inbox'
export {
  CREATE_OPS_INBOX_DDL,
  OPS_INBOX_INDEX_DDL,
  OpsInboxRowInsertSchema,
  OpsInboxRowSchema,
  OpsInboxRowUpdateSchema,
} from './db/tables/ops-inbox'

// ops_session_overrides
export type { OpsSessionOverrideRow } from './db/tables/ops-session-overrides'
export {
  CREATE_OPS_SESSION_OVERRIDES_DDL,
  OpsSessionOverrideRowInsertSchema,
  OpsSessionOverrideRowSchema,
  OpsSessionOverrideRowUpdateSchema,
} from './db/tables/ops-session-overrides'

// ops_session_tags
export type { OpsSessionTagRow } from './db/tables/ops-session-tags'
export {
  CREATE_OPS_SESSION_TAGS_DDL,
  OPS_SESSION_TAGS_INDEX_DDL,
  OpsSessionTagRowInsertSchema,
  OpsSessionTagRowSchema,
} from './db/tables/ops-session-tags'

// ops_tags
export type { OpsTagRow } from './db/tables/ops-tags'
export {
  CREATE_OPS_TAGS_DDL,
  OPS_TAGS_INDEX_DDL,
  OpsTagRowInsertSchema,
  OpsTagRowSchema,
  OpsTagRowUpdateSchema,
} from './db/tables/ops-tags'

// ops_schedules
export type { OpsScheduleRow } from './db/tables/ops-schedules'
export {
  CREATE_OPS_SCHEDULES_DDL,
  OpsScheduleRowInsertSchema,
  OpsScheduleRowSchema,
  OpsScheduleRowUpdateSchema,
} from './db/tables/ops-schedules'

// ops_tasks
export type { OpsTaskRow } from './db/tables/ops-tasks'
export {
  CREATE_OPS_TASKS_DDL,
  OPS_TASKS_INDEX_DDL,
  OpsTaskRowInsertSchema,
  OpsTaskRowSchema,
  OpsTaskRowUpdateSchema,
} from './db/tables/ops-tasks'

// dashboard_pages
export type {
  DashboardPageMeta,
  DashboardPageResponse,
  DashboardPageRow,
  DashboardPagesListResponse,
  PageDefaults,
  PageManifestEntry,
} from './db/tables/dashboard-pages'
export {
  CREATE_DASHBOARD_PAGES_DDL,
  DASHBOARD_PAGES_INDEX_DDL,
  DashboardPageMetaSchema,
  DashboardPageResponseSchema,
  DashboardPageRowInsertSchema,
  DashboardPageRowSchema,
  DashboardPageRowUpdateSchema,
  DashboardPagesListResponseSchema,
  PageDefaultsSchema,
  PageManifestEntrySchema,
} from './db/tables/dashboard-pages'

// page_templates
export type {
  PageTemplateMeta,
  PageTemplateResponse,
  PageTemplateRow,
  PageTemplatesListResponse,
} from './db/tables/page-templates'
export {
  CREATE_PAGE_TEMPLATES_DDL,
  PAGE_TEMPLATES_INDEX_DDL,
  PageTemplateMetaSchema,
  PageTemplateResponseSchema,
  PageTemplateRowInsertSchema,
  PageTemplateRowSchema,
  PageTemplateRowUpdateSchema,
  PageTemplatesListResponseSchema,
} from './db/tables/page-templates'

// otel
export type { OtelEventRow, OtelMetricRow } from './db/tables/otel'
export {
  CREATE_OTEL_EVENTS_DDL,
  CREATE_OTEL_METRICS_DDL,
  OTEL_EVENTS_INDEX_DDL,
  OTEL_METRICS_INDEX_DDL,
  OtelEventRowInsertSchema,
  OtelEventRowSchema,
  OtelMetricRowInsertSchema,
  OtelMetricRowSchema,
} from './db/tables/otel'

// sessions
export type { SessionRow } from './db/tables/sessions'
export {
  CREATE_SESSIONS_DDL,
  SESSIONS_INDEX_DDL,
  SessionRowInsertSchema,
  SessionRowSchema,
  SessionRowUpdateSchema,
} from './db/tables/sessions'

// skills
export type { SkillRow } from './db/tables/skills'
export {
  CREATE_SKILLS_DDL,
  SkillRowInsertSchema,
  SkillRowSchema,
  SkillRowUpdateSchema,
} from './db/tables/skills'

// subagent_sessions
export type { SubagentSessionRow } from './db/tables/subagent-sessions'
export {
  CREATE_SUBAGENT_SESSIONS_DDL,
  SUBAGENT_SESSIONS_INDEX_DDL,
  SubagentSessionRowInsertSchema,
  SubagentSessionRowSchema,
  SubagentSessionRowUpdateSchema,
} from './db/tables/subagent-sessions'

// session_git_branches (issue #178)
export type { SessionGitBranchRow } from './db/tables/session-git-branches'
export {
  CREATE_SESSION_GIT_BRANCHES_DDL,
  SESSION_GIT_BRANCHES_INDEX_DDL,
  SessionGitBranchRowInsertSchema,
  SessionGitBranchRowSchema,
} from './db/tables/session-git-branches'

// session_prs (issue #179)
export type { SessionPrRow } from './db/tables/session-prs'
export {
  CREATE_SESSION_PRS_DDL,
  SESSION_PRS_INDEX_DDL,
  SessionPrRowInsertSchema,
  SessionPrRowSchema,
} from './db/tables/session-prs'

// system, live_session_state, jsonl_offsets, activities
export type {
  ActivityRow,
  JsonlOffsetRow,
  LiveSessionStateRow,
  SystemStateRow,
} from './db/tables/system'
export {
  ACTIVITIES_INDEX_DDL,
  ActivityRowInsertSchema,
  ActivityRowSchema,
  CREATE_ACTIVITIES_DDL,
  CREATE_JSONL_OFFSETS_DDL,
  CREATE_LIVE_SESSION_STATE_DDL,
  CREATE_SYSTEM_STATE_DDL,
  JsonlOffsetRowInsertSchema,
  JsonlOffsetRowSchema,
  JsonlOffsetRowUpdateSchema,
  LiveSessionStateRowInsertSchema,
  LiveSessionStateRowSchema,
  LiveSessionStateRowUpdateSchema,
  SystemStateRowInsertSchema,
  SystemStateRowSchema,
  SystemStateRowUpdateSchema,
} from './db/tables/system'

// token_usage
export type { TokenUsageRow } from './db/tables/token-usage'
export {
  CREATE_TOKEN_USAGE_DDL,
  TokenUsageRowInsertSchema,
  TokenUsageRowSchema,
} from './db/tables/token-usage'

// tool_calls
export type { ToolCallRow } from './db/tables/tool-calls'
export {
  CREATE_TOOL_CALLS_DDL,
  TOOL_CALLS_INDEX_DDL,
  ToolCallRowInsertSchema,
  ToolCallRowSchema,
} from './db/tables/tool-calls'

// signal_labels — per-signal-fire ground truth (replaces struggle_labels)
export type {
  SignalLabelJudgment,
  SignalLabelRow,
} from './db/tables/signal-labels'
export {
  CREATE_SIGNAL_LABELS_DDL,
  SIGNAL_LABELS_INDEX_DDL,
  SignalLabelJudgmentSchema,
  SignalLabelRowInsertSchema,
  SignalLabelRowSchema,
} from './db/tables/signal-labels'

// totp_sessions
export type { TotpSessionRow } from './db/tables/totp'
export {
  CREATE_TOTP_SESSIONS_DDL,
  TOTP_SESSIONS_INDEX_DDL,
  TotpSessionRowInsertSchema,
  TotpSessionRowSchema,
} from './db/tables/totp'

// struggle-detection engine
export {
  computeStruggleScore,
  DUPLICATE_TOOL_WINDOW_EVENTS,
  OUTPUT_COLLAPSE_MIN_RUN,
  OUTPUT_COLLAPSE_TOKEN_THRESHOLD,
  RARE_COMMAND_MIN_MATCHES,
  SCORE_AMBER_THRESHOLD,
  SCORE_PER_HOUR_AMBER_THRESHOLD,
  SCORE_PER_HOUR_RED_THRESHOLD,
  SCORE_RED_THRESHOLD,
  STDERR_RETRY_WINDOW_EVENTS,
  STRUGGLE_WEIGHTS,
  TASK_REMINDER_MIN_FIRES,
  THINKING_SPIKE_LOOKAHEAD_EVENTS,
  THINKING_SPIKE_MIN_BYTES,
  THINKING_SPIKE_MULTIPLE,
  TIME_GAP_THRESHOLD_SECONDS,
} from './struggle'
export { StruggleEvidenceSchema } from './struggle'
export type {
  StruggleEvidence,
  StruggleScore,
  StruggleSignalEvent,
  StruggleSignalKind,
  StruggleSourceEvent,
} from './struggle'
// Schemas — triage
export type {
  SessionSignalsResponse,
  SignalLabel,
  SignalFire,
  TriageResponse,
  TriageSession,
} from './schemas/triage'
export {
  SessionSignalsResponseSchema,
  SignalFireSchema,
  SignalLabelSchema,
  TriageResponseSchema,
  TriageSessionSchema,
} from './schemas/triage'
// Model pricing + id canonicalization (shared by server ingest + dashboard estimate)
export {
  canonicalizeModelId,
  computeModelCostUsd,
  DEFAULT_MODEL_PRICING,
  lookupModelPricing,
  MODEL_PRICING,
  ModelPricingSchema,
} from './models'
export type { ComputeModelCostUsdOpts, ModelPricing } from './models'
// MCP tool-name wire-format parsing
export { splitMcpToolName } from './mcp-tools'
export type { McpToolName } from './mcp-tools'
