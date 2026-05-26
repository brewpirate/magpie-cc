import type { SqliteAdapter } from 'zqlite'
import { readSystemStateValue } from './system-state'

/**
 * `system_state` key holding the operator-toggled debug-logging flag.
 * Stringly-typed `'true'`/`'false'` — the value layer uses
 * {@link readLogDebugEnabled} to coerce.
 */
export const LOG_DEBUG_ENABLED_KEY = 'log_debug_enabled'

/**
 * `system_state` key holding the configured pino destination file path.
 * Read once at server startup (pino destinations can't be hot-swapped
 * after the logger is constructed) — value lookup via
 * {@link readLogFilePath}.
 */
export const LOG_FILE_PATH_KEY = 'log_file_path'

/**
 * Returns true when the operator has enabled debug mode via the config UI.
 * Re-read on each call (single-row SELECT) so the toggle takes effect without
 * a server restart.
 */
export function readLogDebugEnabled(db: SqliteAdapter): boolean {
  return readSystemStateValue(db, LOG_DEBUG_ENABLED_KEY) === 'true'
}

/**
 * Returns the configured log file path, or null if none is set.
 * Changes take effect on next server restart (pino destination cannot be
 * hot-reloaded after the process starts).
 */
export function readLogFilePath(db: SqliteAdapter): string | null {
  return readSystemStateValue(db, LOG_FILE_PATH_KEY)
}
