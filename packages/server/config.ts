/**
 * Single source of truth for server-side environment configuration.
 *
 * Every server runtime read of `process.env` lives here — biome's `noProcessEnv`
 * rule is overridden ONLY for this file (plus tooling: scripts/, the dashboard
 * Playwright config, and the core logger adapter). Call sites import `config`
 * and read `config.dbPath`, `config.port`, etc. instead of touching
 * `process.env` directly.
 *
 * # Design (hybrid pattern)
 *
 * Two passes through the env, for two different guarantees:
 *
 * 1. **Eager Zod validation at module load** — `EnvSchema.safeParse(process.env)`
 *    runs once when this file is first imported. If a known env var is set to a
 *    syntactically-invalid value (e.g. `PORT="not-a-number"`), the server logs
 *    a fatal error to stderr and exits. Inspired by
 *    [hono-open-api-starter `src/env.ts`](https://github.com/w3cj/hono-open-api-starter/blob/main/src/env.ts).
 *
 * 2. **Lazy property getters for reads** — each access re-reads `process.env`
 *    and re-applies its default. Several integration tests mutate
 *    `process.env.<VAR>` per-test (e.g. `CLAUDE_SWITCH_DIR` in
 *    `accounts.test.ts`) and rely on production code picking up the new value
 *    on the next call. Lazy getters preserve that contract.
 *
 * The eager pass gives the fail-fast guarantee at startup; the lazy reads route
 * every access through a single typed surface that's the only place
 * `noProcessEnv` is allowed to lint-pass.
 *
 * Scripts (`scripts/**`), Playwright config, and the core logger adapter keep
 * their own narrow env reads — they're tooling, not runtime, and their biome
 * overrides are scoped to those specific paths.
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { z } from 'zod'

/**
 * Zod schema documenting every env var the server runtime reads.
 *
 * Each field is `.optional()` with a separate default applied at read time —
 * the schema's job is **validation of present values**, not provisioning of
 * defaults. (Defaults live in the getters below so test mutations are picked
 * up the same way undefined-env reads are.)
 */
const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  HOST: z.string().optional(),
  CC_SYNC_INTERVAL: z.coerce.number().int().positive().optional(),
  CC_DB_PATH: z.string().optional(),
  CC_MAX_CONCURRENT: z.coerce.number().int().positive().optional(),
  CC_RETENTION_OTEL_DAYS: z.coerce.number().int().nonnegative().optional(),
  CC_RETENTION_TOOL_CALLS_DAYS: z.coerce
    .number()
    .int()
    .nonnegative()
    .optional(),
  CC_CLAUDE_PROJECTS: z.string().optional(),
  CC_DIR: z.string().optional(),
  CC_PROJECT_ROOT: z.string().optional(),
  SHELL: z.string().optional(),
  HOME: z.string().optional(),
  CLAUDE_SWITCH_DIR: z.string().optional(),
  CLAUDE_CREDS_PATH: z.string().optional(),
  CLAUDE_JSON_PATH: z.string().optional(),
  CLAUDE_SETTINGS_PATH: z.string().optional(),
  MAGPIE_FIELD_NOTES_DIR: z.string().optional(),
  EDITOR: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  CLAUDE_CODE_MAX_RETRIES: z.coerce.number().int().positive().optional(),
  CC_USAGE_CACHE_TTL_MS: z.coerce.number().int().nonnegative().optional(),
})

/**
 * Eager fail-fast validation pass — runs once at module load so a malformed
 * env value (e.g. PORT="abc") aborts startup rather than silently falling back
 * to a default. The getters below do the lazy per-read parsing for test
 * mutability; this pass only guards the present-value case.
 */
const startupParse = EnvSchema.safeParse(process.env)
if (!startupParse.success) {
  // Fail-fast at module load — a malformed env value means the operator's
  // config is broken; running on silently-defaulted values would hide the bug.
  console.error(
    '[config] Invalid server environment:',
    JSON.stringify(startupParse.error.flatten().fieldErrors, null, 2),
  )
  process.exit(1)
}

/**
 * Reads an integer env var at access time, applying `fallback` when the var is
 * unset or parses to NaN. The eager {@link EnvSchema} pass has already rejected
 * malformed values at startup; this lazy re-read exists so per-test
 * `process.env` mutations are reflected on the next getter call. Lives here so
 * the parse-with-fallback contract is identical across every numeric getter.
 */
function envInt(
  key: keyof z.infer<typeof EnvSchema>,
  fallback: number,
): number {
  const value = process.env[key]
  if (value === undefined) return fallback
  const parsed = Number.parseInt(value, 10)
  return Number.isNaN(parsed) ? fallback : parsed
}

/**
 * Reads a string env var, applying `fallback` when unset. Lives here (rather
 * than inline in each getter) so the read-time default contract is uniform —
 * the same string is returned whether the var is absent or a test cleared it.
 */
function envString(
  key: keyof z.infer<typeof EnvSchema>,
  fallback: string,
): string {
  return process.env[key] ?? fallback
}

/**
 * Reads an optional string env var, returning null when unset. Used by getters
 * for genuinely-optional config (no default makes sense — e.g. `EDITOR`,
 * `ANTHROPIC_API_KEY`) where callers must handle the absent case explicitly.
 */
function envOptional(key: keyof z.infer<typeof EnvSchema>): string | null {
  return process.env[key] ?? null
}

/**
 * Operator's home directory, resolved once at module load. Used as the base for
 * the tilde-default paths (`~/.claude`, `~/.claude-switch`, etc.) the getters
 * below fall back to when their env var is unset.
 */
const userHome = homedir()
/**
 * Default mirrors `db.ts`'s historical literal: relative path resolved against
 * `process.cwd()` at read time. Operators set `CC_DB_PATH` for production.
 */
const defaultDbPath = './data/command-centre.db'

/**
 * Typed view of the server's environment configuration. Every property is a
 * lazy getter — accessing it reads the current `process.env` and re-applies
 * defaults / parsing. The Zod schema at the top of this file validates the
 * shape once at module load.
 */
export const config = {
  /** TCP bind port (`PORT`, default 8765). */
  get port(): number {
    return envInt('PORT', 8765)
  },
  /** TCP bind host (`HOST`, default `127.0.0.1`). */
  get host(): string {
    return envString('HOST', '127.0.0.1')
  },
  /** Sync loop interval in milliseconds (`CC_SYNC_INTERVAL` is in seconds, default 120 → 120_000 ms). */
  get syncIntervalMs(): number {
    return envInt('CC_SYNC_INTERVAL', 120) * 1000
  },
  /** Resolved SQLite database path (`CC_DB_PATH`, defaults to `~/.claude/command-centre.db`). */
  get dbPath(): string {
    return resolve(envString('CC_DB_PATH', defaultDbPath))
  },
  /** Dispatcher concurrency cap (`CC_MAX_CONCURRENT`, default 3). */
  get maxConcurrent(): number {
    return envInt('CC_MAX_CONCURRENT', 3)
  },
  /**
   * How long a successful usage-limits result is served from cache before the
   * server calls Anthropic's (itself rate-limited) usage endpoint again
   * (`CC_USAGE_CACHE_TTL_MS`, default 60000 ms). Set to 0 in tests to disable
   * caching and exercise the upstream-call paths directly.
   */
  get usageCacheTtlMs(): number {
    return envInt('CC_USAGE_CACHE_TTL_MS', 60_000)
  },
  /** Retention window for OTEL events in days (`CC_RETENTION_OTEL_DAYS`, default 0 = keep forever). */
  get retentionOtelDays(): number {
    return envInt('CC_RETENTION_OTEL_DAYS', 0)
  },
  /** Retention window for tool-call rows in days (`CC_RETENTION_TOOL_CALLS_DAYS`, default 0 = keep forever). */
  get retentionToolCallsDays(): number {
    return envInt('CC_RETENTION_TOOL_CALLS_DAYS', 0)
  },
  /**
   * Claude Code root directory (`CC_DIR`, defaults to `~/.claude`). Common
   * prefix for {@link claudeProjectsDir}, the memory dirs the dashboard reads,
   * and the doctor/setup scripts' state files. Migrate inline
   * `join(homedir(), '.claude', ...)` constructions to compose from this.
   *
   * A leading `~/` in the env value expands to the operator's home — same
   * reasoning as `claudeProjectsDir`: operators set tilde-prefixed paths in
   * `.env` files, and shell expansion doesn't apply there.
   */
  get claudeDir(): string {
    const raw = envString('CC_DIR', join(userHome, '.claude'))
    return raw.startsWith('~') ? raw.replace(/^~/, userHome) : raw
  },
  /**
   * Source root for Claude Code JSONL sessions (`CC_CLAUDE_PROJECTS`, defaults
   * to `~/.claude/projects`). A leading `~/` in the env value expands to the
   * operator's home directory — operators set this to a literal tilde-prefixed
   * path in `.env` files, and we need to honor that without requiring shell
   * expansion.
   */
  get claudeProjectsDir(): string {
    const raw = envString(
      'CC_CLAUDE_PROJECTS',
      join(userHome, '.claude', 'projects'),
    )
    return raw.startsWith('~') ? raw.replace(/^~/, userHome) : raw
  },
  /** Optional override for the project root used by sync-skills (`CC_PROJECT_ROOT`). */
  get projectRoot(): string | null {
    return envOptional('CC_PROJECT_ROOT')
  },
  /** Terminal shell binary (`SHELL`, default `/bin/bash`). */
  get shell(): string {
    return envString('SHELL', '/bin/bash')
  },
  /** Terminal home directory (`HOME`, default `/`). */
  get terminalHome(): string {
    return envString('HOME', '/')
  },
  /** Account-switching state dir (`CLAUDE_SWITCH_DIR`, defaults to `~/.claude-switch`). */
  get claudeSwitchDir(): string {
    return envString('CLAUDE_SWITCH_DIR', join(userHome, '.claude-switch'))
  },
  /** Path to the Claude credentials file (`CLAUDE_CREDS_PATH`, defaults to `~/.claude/.credentials.json`). */
  get claudeCredsPath(): string {
    return envString(
      'CLAUDE_CREDS_PATH',
      join(userHome, '.claude', '.credentials.json'),
    )
  },
  /** Path to the Claude settings JSON (`CLAUDE_JSON_PATH`, defaults to `~/.claude.json`). */
  get claudeJsonPath(): string {
    return envString('CLAUDE_JSON_PATH', join(userHome, '.claude.json'))
  },
  /** Path to Claude Code's settings.json (`CLAUDE_SETTINGS_PATH`, defaults to `~/.claude/settings.json`). */
  get claudeSettingsPath(): string {
    return envString(
      'CLAUDE_SETTINGS_PATH',
      join(userHome, '.claude', 'settings.json'),
    )
  },
  /** Field-notes root (`MAGPIE_FIELD_NOTES_DIR`, defaults to `~/.claude/field-notes`). */
  get magpieFieldNotesDir(): string {
    return envString(
      'MAGPIE_FIELD_NOTES_DIR',
      join(userHome, '.claude', 'field-notes'),
    )
  },
  /** Preferred `$EDITOR` for field-notes-edit dispatch — null when unset (UI prompts to set it). */
  get editor(): string | null {
    return envOptional('EDITOR')
  },
  /** Anthropic API key for scheduled jobs / direct API access (`ANTHROPIC_API_KEY`). */
  get anthropicApiKey(): string | null {
    return envOptional('ANTHROPIC_API_KEY')
  },
  /** Max retry budget for Claude Code observability (`CLAUDE_CODE_MAX_RETRIES`, default 10). */
  get claudeCodeMaxRetries(): number {
    return envInt('CLAUDE_CODE_MAX_RETRIES', 10)
  },
  /**
   * Shallow snapshot of `process.env` for child-process inheritance (e.g. the
   * terminal WS spawning a shell — it needs the operator's full `$PATH`, locale,
   * SSH agent, etc.). This is the ONE place where exposing the raw env outside
   * config.ts is legitimate; we expose it as a getter rather than letting the
   * caller read `process.env` directly so every env touch still routes through
   * this module.
   */
  get inheritEnv(): NodeJS.ProcessEnv {
    return { ...process.env }
  },
} as const

/** Resolved default DB path — exported for callers that need the literal default without env override applied. */
export const DEFAULT_DB_PATH: string = defaultDbPath
