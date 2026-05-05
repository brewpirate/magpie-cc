import type { Database } from 'bun:sqlite'

export const LOG_DEBUG_ENABLED_KEY = 'log_debug_enabled'
export const LOG_FILE_PATH_KEY = 'log_file_path'

function readSystemStateValue(db: Database, key: string): string | null {
  const row = db
    .prepare(`SELECT value FROM system_state WHERE key=?`)
    .get(key) as { value: string } | undefined
  return row?.value ?? null
}

/**
 * Returns true when the operator has enabled debug mode via the config UI.
 * Re-read on each call (single-row SELECT) so the toggle takes effect without
 * a server restart.
 */
export function readLogDebugEnabled(db: Database): boolean {
  return readSystemStateValue(db, LOG_DEBUG_ENABLED_KEY) === 'true'
}

/**
 * Returns the configured log file path, or null if none is set.
 * Changes take effect on next server restart (pino destination cannot be
 * hot-reloaded after the process starts).
 */
export function readLogFilePath(db: Database): string | null {
  return readSystemStateValue(db, LOG_FILE_PATH_KEY)
}
