import {
  ANTHROPIC_RATE_DEFAULT_PER_MIN,
  type OpsConfig,
  type OpsConfigBody,
  OpsConfigSchema,
  REFRESH_BUCKET_DEFAULTS_MS,
  REFRESH_BUCKETS,
  type RefreshBucket,
  SERVER_TASK_DEFAULTS_MS,
  SERVER_TASK_KEYS,
  type ServerTaskKey,
} from '@magpie/core'
import type { SqliteAdapter } from 'zqlite'
import { config } from '../../config'
import { readSystemStateValue, writeSystemStateValue } from '../system-state'

/**
 * Prefix for every operational-config `system_state` key so the rows are
 * grep-able and namespaced away from the other settings (TOTP, logging, CORS).
 */
const OPS_KEY_PREFIX = 'ops_config:'

/** `system_state` key for a refresh-bucket override, e.g. `ops_config:refresh_live`. */
function refreshBucketKey(bucket: RefreshBucket): string {
  return `${OPS_KEY_PREFIX}refresh_${bucket}`
}

/** `system_state` key for a server-task interval override, e.g. `ops_config:task_sync`. */
function serverTaskKey(task: ServerTaskKey): string {
  return `${OPS_KEY_PREFIX}task_${task}`
}

/** `system_state` key for the Anthropic per-credential rate cap (calls/min). */
const ANTHROPIC_RATE_KEY = `${OPS_KEY_PREFIX}anthropic_rate_limit_per_min`

/** `system_state` key for the usage-limits result-cache TTL (ms). */
const ANTHROPIC_USAGE_CACHE_TTL_KEY = `${OPS_KEY_PREFIX}anthropic_usage_cache_ttl_ms`

/**
 * Reads an integer setting from `system_state`, falling back to the given
 * default when the key is absent or holds a non-integer string. The fallback
 * IS the precedence chain's lower rungs: callers pass the env-derived value (or
 * the core default) so a stored override wins, then env, then default.
 */
function readIntSetting(
  db: SqliteAdapter,
  key: string,
  fallback: number,
): number {
  const raw = readSystemStateValue(db, key)
  if (raw === null) return fallback
  const parsed = parseInt(raw, 10)
  return Number.isNaN(parsed) ? fallback : parsed
}

/**
 * Lower-rung fallback for a server-task interval. `sync` is the one task with
 * an env knob (`CC_SYNC_INTERVAL` → `config.syncIntervalMs`), so its env value
 * sits between a stored override and the core default; the other four fall
 * straight back to the core default.
 */
function serverTaskFallbackMs(task: ServerTaskKey): number {
  return task === 'sync' ? config.syncIntervalMs : SERVER_TASK_DEFAULTS_MS[task]
}

/**
 * Resolves the full operational config from `system_state` overrides layered
 * over env and the core defaults, then parses the assembled shape through
 * {@link OpsConfigSchema} so the returned object is validated (and typed)
 * rather than cast.
 */
function resolveOpsConfig(db: SqliteAdapter): OpsConfig {
  const refreshBuckets = Object.fromEntries(
    REFRESH_BUCKETS.map((bucket) => [
      bucket,
      readIntSetting(
        db,
        refreshBucketKey(bucket),
        REFRESH_BUCKET_DEFAULTS_MS[bucket],
      ),
    ]),
  )
  const serverTasks = Object.fromEntries(
    SERVER_TASK_KEYS.map((task) => [
      task,
      readIntSetting(db, serverTaskKey(task), serverTaskFallbackMs(task)),
    ]),
  )
  const anthropic = {
    rateLimitPerMin: readIntSetting(
      db,
      ANTHROPIC_RATE_KEY,
      ANTHROPIC_RATE_DEFAULT_PER_MIN,
    ),
    // TTL fallback is config.usageCacheTtlMs (env CC_USAGE_CACHE_TTL_MS, itself
    // defaulting to the core default), preserving the env rung of precedence.
    usageCacheTtlMs: readIntSetting(
      db,
      ANTHROPIC_USAGE_CACHE_TTL_KEY,
      config.usageCacheTtlMs,
    ),
  }
  return OpsConfigSchema.parse({ refreshBuckets, serverTasks, anthropic })
}

/**
 * Persists the provided (partial) overrides to `system_state`. Only keys
 * present in the body are written, so the dashboard can save one section
 * without clobbering the others — mirroring the terminal/logging config routes.
 */
function persistOpsConfig(db: SqliteAdapter, body: OpsConfigBody): void {
  if (body.refreshBuckets) {
    for (const bucket of REFRESH_BUCKETS) {
      const value = body.refreshBuckets[bucket]
      if (value !== undefined) {
        writeSystemStateValue(db, refreshBucketKey(bucket), String(value))
      }
    }
  }
  if (body.serverTasks) {
    for (const task of SERVER_TASK_KEYS) {
      const value = body.serverTasks[task]
      if (value !== undefined) {
        writeSystemStateValue(db, serverTaskKey(task), String(value))
      }
    }
  }
  if (body.anthropic) {
    if (body.anthropic.rateLimitPerMin !== undefined) {
      writeSystemStateValue(
        db,
        ANTHROPIC_RATE_KEY,
        String(body.anthropic.rateLimitPerMin),
      )
    }
    if (body.anthropic.usageCacheTtlMs !== undefined) {
      writeSystemStateValue(
        db,
        ANTHROPIC_USAGE_CACHE_TTL_KEY,
        String(body.anthropic.usageCacheTtlMs),
      )
    }
  }
}

/**
 * In-memory operational-config store. `read()` is the hot path the background
 * loops and the Anthropic rate limiter call on every tick/request — it returns
 * the cached object so neither pays a SQLite read per tick. `write()` persists
 * to `system_state` (durable) then refreshes the cache, so a config save takes
 * effect live without a restart.
 */
export interface OpsConfigStore {
  /** The cached resolved config — cheap, called on every loop tick / rate check. */
  read(): OpsConfig
  /** Re-read from `system_state` and replace the cache; returns the new config. */
  refresh(): OpsConfig
  /** Persist a partial override, refresh the cache, return the new config. */
  write(body: OpsConfigBody): OpsConfig
}

/**
 * Factory for the {@link OpsConfigStore}, holding the cache in closure rather
 * than module scope (per `dependency-injection.md` — no module-level mutable
 * state). Constructed once at the `index.ts` entry point and injected into the
 * config route, the background loops, and the Anthropic client, exactly like
 * the `db` singleton.
 */
export function createOpsConfig(db: SqliteAdapter): OpsConfigStore {
  let cached: OpsConfig = resolveOpsConfig(db)
  return {
    read: (): OpsConfig => cached,
    refresh: (): OpsConfig => {
      cached = resolveOpsConfig(db)
      return cached
    },
    write: (body: OpsConfigBody): OpsConfig => {
      persistOpsConfig(db, body)
      cached = resolveOpsConfig(db)
      return cached
    },
  }
}
