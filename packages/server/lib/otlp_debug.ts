import type { Database } from 'bun:sqlite'
import { createLogger, errorMessage } from '@magpie/core'
import { appendFileSync, ensureDirSync } from '@magpie/core/fs'
import { dirname, join } from 'node:path'
import { config } from '../config'
import { readLogDebugEnabled } from './logging-config'

/** Module logger for the raw-OTLP debug-capture sink. */
const logger = createLogger('otlp-debug')

/**
 * Operator-toggled raw-OTLP capture. When the **Debug mode** toggle is on
 * (`system_state.log_debug_enabled`, exposed in the dashboard's `/config`
 * panel and shared with the pino raw-payload logger), every OTLP
 * `POST /v1/logs` and `POST /v1/metrics` batch is appended as one JSONL
 * line to a daily file under `<data-dir>/otlp-debug/`.
 *
 * The dump happens **before** validation / parsing so it captures malformed
 * payloads too — useful for diagnosing "why was this record dropped" or
 * "what attribute names is Claude actually emitting" investigations.
 *
 * Filenames are daily (e.g. `logs-2026-05-18.jsonl`) so files stay bounded.
 * Operators rotate / delete manually.
 *
 * When the toggle is off (the default), this function is a near-no-op: one
 * single-row SELECT, one comparison, then return. No filesystem syscalls.
 */
export interface AppendOtlpDebugDumpOpts {
  db: Database
  kind: 'logs' | 'metrics'
  body: unknown
  /**
   * Optional override for the parent `data/` directory. Defaults to the
   * directory containing the configured DB path (`CC_DB_PATH` or the
   * baked-in default). Tests pass a temp dir to keep dumps isolated.
   */
  dataDir?: string
  /**
   * Optional clock override for deterministic tests. Defaults to `new Date()`.
   */
  now?: Date
}

/**
 * Appends a raw OTLP payload to the debug-dump file (under the data dir)
 * when operator debug mode is enabled via {@link LOG_DEBUG_ENABLED_KEY}.
 * Used to capture exactly what Claude Code's exporter sent when the
 * parser drops a record — the debug file lets us replay normalisation
 * without rebuilding from logs.
 */
export function appendOtlpDebugDump(opts: AppendOtlpDebugDumpOpts): void {
  const { db, kind, body, dataDir, now } = opts
  if (!readLogDebugEnabled(db)) return

  const nowDate = now ?? new Date()
  const isoTimestamp = nowDate.toISOString()
  const directory = join(dataDir ?? defaultDataDir(), 'otlp-debug')
  const path = join(directory, `${kind}-${isoTimestamp.slice(0, 10)}.jsonl`)

  try {
    ensureDirSync(directory)
    const line = `${JSON.stringify({ timestamp: isoTimestamp, body })}\n`
    appendFileSync(path, line)
  } catch (err) {
    // Debug capture must never break the ingest path. Log and move on.
    logger.warn({ err: errorMessage(err), path }, 'otlp debug dump failed')
  }
}

/**
 * Default parent directory for debug dumps when the caller doesn't override it:
 * the directory holding the configured DB, so dumps sit alongside the data they
 * describe. Tests pass an explicit dataDir to keep dumps out of the real tree.
 */
function defaultDataDir(): string {
  return dirname(config.dbPath)
}
