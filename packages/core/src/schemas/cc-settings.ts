import { z } from 'zod'

/** A single hook command entry inside a Claude Code settings hook rule. */
export const ClaudeSettingsHookCommandSchema = z.object({
  type: z.literal('command'),
  command: z.string(),
})
export type ClaudeSettingsHookCommand = z.infer<
  typeof ClaudeSettingsHookCommandSchema
>

/** A matcher + its ordered hook commands (one rule in a hook event array). */
export const ClaudeSettingsHookRuleSchema = z.object({
  matcher: z.string(),
  hooks: z.array(ClaudeSettingsHookCommandSchema),
})
export type ClaudeSettingsHookRule = z.infer<
  typeof ClaudeSettingsHookRuleSchema
>

/** An MCP server entry in `settings.json` `mcpServers`. */
export const ClaudeSettingsMcpServerSchema = z.object({
  type: z.enum(['stdio', 'sse']),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
})
export type ClaudeSettingsMcpServer = z.infer<
  typeof ClaudeSettingsMcpServerSchema
>

/** One settings-file backup listed by `/api/cc-settings/backups`. */
export const ClaudeSettingsBackupSchema = z.object({
  filename: z.string(),
  timestamp: z.iso.datetime(),
  size_bytes: z.number(),
})
export type ClaudeSettingsBackup = z.infer<typeof ClaudeSettingsBackupSchema>

const HookRulesSchema = z.array(ClaudeSettingsHookRuleSchema)

/** A saved SSH target the dashboard can open a remote terminal against. */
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
 * settings file the dashboard's Config page edits). Field-by-field mirror of
 * Claude Code's accepted top-level keys; uses `.passthrough()` so the dashboard
 * never drops a setting it doesn't yet know about during a round-trip
 * read/write. (The server treats the file as an opaque record — this rich
 * shape exists for the dashboard's typed Config UI.)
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
