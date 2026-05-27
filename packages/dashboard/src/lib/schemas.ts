import {
  SessionBranchSchema,
  SessionForkInfoSchema,
  SessionGitBranchSchema,
  SessionLineageSummarySchema,
  SessionPrSchema,
  SessionSchema,
  SignalLabelJudgmentSchema,
} from '@helios/core'

export {
  type SignalLabelJudgment,
  SignalLabelJudgmentSchema,
} from '@helios/core'

import type { RangePreset } from '@helios/core'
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

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  ts: z.string(),
})
export type HealthResponse = z.infer<typeof HealthResponseSchema>

export const SystemHealthSchema = z.object({
  ok: z.boolean(),
  uptime_ms: z.number(),
  memory_rss_mb: z.number(),
  otel_last_event_at: z.iso.datetime().nullable(),
  sync_last_at: z.iso.datetime().nullable(),
  otel_drops_total: z.number(),
  tzname: z.string(),
})
export type SystemHealth = z.infer<typeof SystemHealthSchema>

export const SummarySchema = z.object({
  today_sessions: z.number(),
  today_tokens: z.number(),
  today_tools: z.number(),
  today_errors: z.number(),
  week_sessions: z.number(),
  week_tokens: z.number(),
})
export type Summary = z.infer<typeof SummarySchema>

export const SessionsResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  sessions: z.array(SessionSchema),
})
export type SessionsResponse = z.infer<typeof SessionsResponseSchema>

/**
 * Envelope returned by `GET /api/sessions/:id`. The server wraps the session
 * row (with `user_title` + `tags` from the Phase 1 LEFT JOIN) alongside its
 * tool-call list. The detail page only consumes `.session`; `tools` is kept as
 * `unknown[]` since no UI surface reads it yet — validating it would couple
 * this schema to a server shape nothing depends on. Issue #113 Phase 2.
 */
export const SessionDetailResponseSchema = z.object({
  session: SessionSchema,
  tools: z.array(z.unknown()),
  /**
   * Fork lineage (issue #175). `forked_from` is the immediate-parent pointer
   * (NULL for root sessions); `branches` is sessions pointing back to this
   * one. Both default-tolerant on the dashboard side so older server
   * deployments without the lineage fields don't break the parse.
   */
  forked_from: SessionForkInfoSchema.nullable().default(null),
  branches: z.array(SessionBranchSchema).default([]),
  /**
   * Every unique gitBranch value seen in this session's JSONL events (issue
   * #178). Sorted last-active first by the server; the dashboard uses
   * `is_last_active` to mark the primary chip and `last_seen_at` to order
   * the rest.
   */
  git_branches: z.array(SessionGitBranchSchema).default([]),
  /**
   * Pull requests referenced by this session's `pr-link` events (issue
   * #179). State-less; the UI renders `#NNN` pills linking to `pr_url`.
   */
  prs: z.array(SessionPrSchema).default([]),
  /**
   * Recursive ancestor/descendant counts + max depth (issue #180). Defaults
   * to all-zero so older server deployments without the summary don't
   * break the parse.
   */
  lineage_summary: SessionLineageSummarySchema.default({
    ancestor_count: 0,
    descendant_count: 0,
    max_depth: 0,
  }),
})
export type SessionDetailResponse = z.infer<typeof SessionDetailResponseSchema>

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

export const DiaryEntrySummarySchema = z.object({
  date: z.string(),
  entry_count: z.number(),
  preview: z.string(),
  size_bytes: z.number(),
  modified_at: z.iso.datetime(),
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
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  // P1/#154 — last activity timestamp. Used by consumers that need to
  // bound rendering at "data ends here" rather than treating a null
  // ended_at as "still running indefinitely."
  last_event_ts: z.iso.datetime().nullable(),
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
  modified_at: z.iso.datetime(),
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

export const ProductivityTotalsSchema = z.record(z.string(), z.number())
export type ProductivityTotals = z.infer<typeof ProductivityTotalsSchema>

// ── Dashboard-side response schemas for endpoints whose server routes
// ── declare loose `z.record(z.string(), z.unknown())` for per-row shape.
// ── These tighten the contract at the dashboard boundary so consumer
// ── components can drop inline-interface shadows + unsafe casts.

/** One row of the per-day hook-fire breakdown returned by `/api/hooks/activity`. */
export const HookActivityRowSchema = z.object({
  hook_name: z.string().nullable(),
  plugin_name: z.string().nullable(),
  date: z.string(),
  fires: z.number(),
})
export type HookActivityRow = z.infer<typeof HookActivityRowSchema>

/** Response of `/api/hooks/activity`. */
export const HookActivityResponseSchema = z.object({
  totalFires: z.number(),
  uniqueSessions: z.number().optional(),
  daily: z.array(HookActivityRowSchema),
})
export type HookActivityResponse = z.infer<typeof HookActivityResponseSchema>

/** Per-tool accept-rate row inside the edit-decisions response. */
export const EditDecisionsByToolRowSchema = z.object({
  tool_name: z.string(),
  decision: z.enum(['accept', 'reject']),
  count: z.number(),
})
export type EditDecisionsByToolRow = z.infer<
  typeof EditDecisionsByToolRowSchema
>

/** Response of `/api/tools/edit-decisions`. */
export const EditDecisionsResponseSchema = z.object({
  total: z.number(),
  accepted: z.number(),
  accept_rate: z.number().nullable(),
  low_sample: z.boolean(),
  by_tool: z.array(EditDecisionsByToolRowSchema),
})
export type EditDecisionsResponse = z.infer<typeof EditDecisionsResponseSchema>

/** Per-day commit / PR / LOC row inside the productivity response. */
export const ProductivityDailyRowSchema = z.object({
  date: z.string(),
  metric_name: z.string(),
  total: z.number(),
})
export type ProductivityDailyRow = z.infer<typeof ProductivityDailyRowSchema>

/** Response of `/api/activity/productivity`. */
export const ProductivityResponseSchema = z.object({
  totals: z.record(z.string(), z.number()),
  daily: z.array(ProductivityDailyRowSchema),
})
export type ProductivityResponse = z.infer<typeof ProductivityResponseSchema>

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

export const ClaudeSettingsSshConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  sshHost: z.string(),
  sshPort: z.number().optional(),
  sshIdentityFile: z.string().optional(),
  startDirectory: z.string().optional(),
})
export type ClaudeSettingsSshConfig = z.infer<
  typeof ClaudeSettingsSshConfigSchema
>

/**
 * Schema for the contents of `~/.claude/settings.json` (the Claude Code
 * settings file the dashboard's Config page edits). Field-by-field
 * mirror of Claude Code's accepted top-level keys; uses
 * `.passthrough()` so the dashboard never drops a setting it doesn't
 * yet know about during a round-trip read/write.
 */
export const ClaudeSettingsSchema = z
  .object({
    // ── General ──────────────────────────────────────────────────
    model: z.string().optional(),
    availableModels: z.array(z.string()).optional(),
    autoUpdatesChannel: z.enum(['stable', 'latest']).optional(),
    minimumVersion: z.string().optional(),
    language: z.string().optional(),
    defaultShell: z.enum(['bash', 'powershell']).optional(),
    cleanupPeriodDays: z.number().optional(),
    // ── Model & Thinking ─────────────────────────────────────────
    effortLevel: z.enum(['low', 'medium', 'high', 'xhigh']).optional(),
    alwaysThinkingEnabled: z.boolean().optional(),
    showThinkingSummaries: z.boolean().optional(),
    // ── UI & Display ─────────────────────────────────────────────
    theme: z.enum(['dark', 'light', 'system']).optional(),
    tui: z.enum(['fullscreen', 'default']).optional(),
    editorMode: z.enum(['normal', 'vim']).optional(),
    viewMode: z.enum(['default', 'verbose', 'focus']).optional(),
    preferredNotifChannel: z.string().optional(),
    autoScrollEnabled: z.boolean().optional(),
    awaySummaryEnabled: z.boolean().optional(),
    showTurnDuration: z.boolean().optional(),
    terminalProgressBarEnabled: z.boolean().optional(),
    syntaxHighlightingDisabled: z.boolean().optional(),
    prefersReducedMotion: z.boolean().optional(),
    spinnerTipsEnabled: z.boolean().optional(),
    // ── Files & Memory ───────────────────────────────────────────
    respectGitignore: z.boolean().optional(),
    autoMemoryEnabled: z.boolean().optional(),
    autoMemoryDirectory: z.string().optional(),
    plansDirectory: z.string().optional(),
    // ── Environment ──────────────────────────────────────────────
    env: z.record(z.string(), z.string()).optional(),
    apiKeyHelper: z.string().optional(),
    // ── Permissions ──────────────────────────────────────────────
    permissions: z
      .object({
        allow: z.array(z.string()).optional(),
        deny: z.array(z.string()).optional(),
        ask: z.array(z.string()).optional(),
        defaultMode: z.string().optional(),
        additionalDirectories: z.array(z.string()).optional(),
        disableBypassPermissionsMode: z.string().optional(),
        skipDangerousModePermissionPrompt: z.boolean().optional(),
      })
      .optional(),
    // ── Hooks ────────────────────────────────────────────────────
    hooks: z
      .object({
        PreToolUse: HookRulesSchema.optional(),
        PostToolUse: HookRulesSchema.optional(),
        Notification: HookRulesSchema.optional(),
        Stop: HookRulesSchema.optional(),
        SubagentStop: HookRulesSchema.optional(),
      })
      .optional(),
    // ── MCP Servers ──────────────────────────────────────────────
    mcpServers: z.record(z.string(), ClaudeSettingsMcpServerSchema).optional(),
    enableAllProjectMcpServers: z.boolean().optional(),
    enabledMcpjsonServers: z.array(z.string()).optional(),
    disabledMcpjsonServers: z.array(z.string()).optional(),
    // ── Attribution & Git ────────────────────────────────────────
    attribution: z
      .object({
        commit: z.string().optional(),
        pr: z.string().optional(),
      })
      .optional(),
    includeGitInstructions: z.boolean().optional(),
    prUrlTemplate: z.string().optional(),
    // ── Agent Teams ──────────────────────────────────────────────
    teammateMode: z.enum(['auto', 'in-process', 'tmux']).optional(),
    // ── Voice ────────────────────────────────────────────────────
    voice: z
      .object({
        enabled: z.boolean().optional(),
        mode: z.enum(['hold', 'tap']).optional(),
        autoSubmit: z.boolean().optional(),
      })
      .optional(),
    // ── Worktrees ────────────────────────────────────────────────
    worktree: z
      .object({
        baseRef: z.enum(['fresh', 'head']).optional(),
        symlinkDirectories: z.array(z.string()).optional(),
        sparsePaths: z.array(z.string()).optional(),
      })
      .optional(),
    // ── Sandbox ──────────────────────────────────────────────────
    sandbox: z
      .object({
        enabled: z.boolean().optional(),
        failIfUnavailable: z.boolean().optional(),
        autoAllowBashIfSandboxed: z.boolean().optional(),
        excludedCommands: z.array(z.string()).optional(),
        allowUnsandboxedCommands: z.boolean().optional(),
        filesystem: z
          .object({
            allowWrite: z.array(z.string()).optional(),
            denyWrite: z.array(z.string()).optional(),
            denyRead: z.array(z.string()).optional(),
            allowRead: z.array(z.string()).optional(),
          })
          .optional(),
        network: z
          .object({
            allowedDomains: z.array(z.string()).optional(),
            deniedDomains: z.array(z.string()).optional(),
          })
          .optional(),
      })
      .optional(),
    // ── SSH ──────────────────────────────────────────────────────
    sshConfigs: z.array(ClaudeSettingsSshConfigSchema).optional(),
    // ── Plugins ──────────────────────────────────────────────────
    enabledPlugins: z.record(z.string(), z.boolean()).optional(),
    extraKnownMarketplaces: z
      .record(
        z.string(),
        z.object({
          source: z.object({
            source: z.enum(['github', 'directory']),
            repo: z.string().optional(),
            path: z.string().optional(),
          }),
        }),
      )
      .optional(),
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
  plan: z.string().nullable(),
  subscriptionType: z.string().nullable(),
})
export type CurrentIdentity = z.infer<typeof CurrentIdentitySchema>

const UsageLimitItemSchema = z.object({
  name: z.string(),
  used_pct: z.number(),
  reset_at: z.iso.datetime().nullable(),
  message: z.string().nullable(),
})

export const UsageLimitsSchema = z.object({
  available: z.boolean(),
  plan: z.string().nullable(),
  session: z
    .object({ used_pct: z.number(), resets_at: z.iso.datetime().nullable() })
    .nullable(),
  weekly: z.array(UsageLimitItemSchema),
  extra_usage: z
    .object({
      spent_usd: z.number(),
      limit_usd: z.number().nullable(),
      balance_usd: z.number().nullable(),
      resets_at: z.iso.datetime().nullable(),
    })
    .nullable(),
  fetched_at: z.iso.datetime(),
})
export type UsageLimits = z.infer<typeof UsageLimitsSchema>

export const TerminalConfigSchema = z.object({
  totpEnabled: z.boolean(),
  sessionDurationMinutes: z.number(),
  corsOrigins: z.string(),
})
export type TerminalConfig = z.infer<typeof TerminalConfigSchema>

export const TotpSessionSchema = z.object({
  token: z.string(),
  expiresAt: z.iso.datetime(),
})
export type TotpSession = z.infer<typeof TotpSessionSchema>

/** Probe response for `/api/terminal/config` — reports whether the WS endpoint requires TOTP. */
export const TerminalAuthModeSchema = z.object({
  auth: z.enum(['totp', 'none']),
})
export type TerminalAuthMode = z.infer<typeof TerminalAuthModeSchema>

/** Single project entry returned by `/api/sessions/projects/list`. */
export const TerminalProjectListItemSchema = z.object({
  cwd: z.string(),
  session_count: z.number(),
  last_active: z.iso.datetime().nullable(),
})
export type TerminalProjectListItem = z.infer<
  typeof TerminalProjectListItemSchema
>

/** Response for `/api/sessions/projects/list` — distinct project cwds by recent activity. */
export const TerminalProjectsListSchema = z.object({
  projects: z.array(TerminalProjectListItemSchema),
})
export type TerminalProjectsList = z.infer<typeof TerminalProjectsListSchema>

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

export const ProjectListItemSchema = z.object({
  hash: z.string(),
  display_cwd: z.string(),
  raw_cwd: z.string().nullable(),
  session_count: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number(),
  error_count: z.number(),
  last_active_at: z.iso.datetime().nullable(),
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
  last_active_at: z.iso.datetime().nullable(),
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

/**
 * Detail-view extension of `ProjectMemoryItemSchema` — adds the full
 * markdown `body`. Lighter list-view schemas omit the body to keep
 * the index page payload small; this schema is parsed only on
 * detail-fetch paths.
 */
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

export const LoggingConfigSchema = z.object({
  debugEnabled: z.boolean(),
  filePath: z.string().nullable(),
})
export type LoggingConfig = z.infer<typeof LoggingConfigSchema>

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

const ClaudeStatusComponentSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  group: z.boolean(),
  showcase: z.boolean(),
})

export const ClaudeStatusSchema = z.object({
  status: z.object({
    indicator: z.string(),
    description: z.string(),
  }),
  components: z.array(ClaudeStatusComponentSchema),
})
export type ClaudeStatus = z.infer<typeof ClaudeStatusSchema>
