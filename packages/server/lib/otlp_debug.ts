import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createLogger } from '@helios/core'
import { DEFAULT_DB_PATH } from '../db'

const logger = createLogger('otlp-debug')

/**
 * Operator-toggled raw-OTLP capture (issue #171). When the `DEBUG_OTEL` env
 * var is set to a truthy value, every OTLP `POST /v1/logs` and `POST /v1/metrics`
 * batch is appended as one JSONL line to a daily file under `<data-dir>/otlp-debug/`.
 *
 * The dump happens **before** validation / parsing so it captures malformed
 * payloads too — useful for diagnosing "why was this record dropped" or
 * "what attribute names is Claude actually emitting" investigations.
 *
 * Filenames are daily (e.g. `logs-2026-05-18.jsonl`) so files stay bounded.
 * Operators rotate / delete manually for now (out of scope per the issue).
 *
 * When `DEBUG_OTEL` is unset (the default), this function is a near-no-op:
 * one env read, one boolean check, then return. No filesystem syscalls.
 */
export interface AppendOtlpDebugDumpOpts {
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

export function appendOtlpDebugDump(opts: AppendOtlpDebugDumpOpts): void {
  if (!isDebugOtelEnabled()) return
  const { kind, body, dataDir, now } = opts

  const dir = join(dataDir ?? defaultDataDir(), 'otlp-debug')
  const dateStamp = (now ?? new Date()).toISOString().slice(0, 10)
  const path = join(dir, `${kind}-${dateStamp}.jsonl`)

  try {
    mkdirSync(dir, { recursive: true })
    const line = `${JSON.stringify({ ts: (now ?? new Date()).toISOString(), body })}\n`
    appendFileSync(path, line)
  } catch (err) {
    // Debug capture must never break the ingest path. Log and move on.
    logger.warn(
      { err: err instanceof Error ? err.message : String(err), path },
      'otlp debug dump failed',
    )
  }
}

/**
 * `DEBUG_OTEL=1`, `DEBUG_OTEL=true`, `DEBUG_OTEL=yes` all enable. Empty
 * string, `0`, `false`, and unset all disable. Matches the convention used
 * elsewhere in the codebase for boolean env vars.
 */
function isDebugOtelEnabled(): boolean {
  const v = process.env.DEBUG_OTEL
  if (!v) return false
  const normalized = v.toLowerCase()
  return normalized !== '0' && normalized !== 'false' && normalized !== ''
}

function defaultDataDir(): string {
  return dirname(resolve(process.env.CC_DB_PATH ?? DEFAULT_DB_PATH))
}
