import { PinoAdapter } from './adapters/pino'
import type { BoundLogger, LoggerAdapter } from './types'

export { PinoAdapter } from './adapters/pino'
export { WinstonAdapter, type WinstonLike } from './adapters/winston'
export type { BoundLogger, LoggerAdapter }

let defaultAdapter: LoggerAdapter | undefined

function getDefaultAdapter(): LoggerAdapter {
  if (defaultAdapter === undefined) {
    defaultAdapter = new PinoAdapter()
  }
  return defaultAdapter
}

/**
 * Creates a structured logger scoped to the given module name. Uses the
 * {@link PinoAdapter} by default; pass a custom adapter to switch backends.
 *
 * The default adapter is instantiated lazily on first call so that importing
 * `@helios/core` in browser environments (e.g. the dashboard) does not trigger
 * Node/Bun-only side effects.
 *
 * Every log record produced by the returned logger will include a `module`
 * field so log aggregators can filter by origin without relying on message
 * text patterns.
 *
 * @param module - Short identifier for the calling module, e.g. `'sessions'`
 * @param options.adapter - Override the default pino adapter with a custom one
 *
 * @example
 * ```typescript
 * const logger = createLogger('sync')
 * logger.info({ sessionId }, 'Session synced')
 * logger.error({ err, sessionId }, 'Sync failed')
 * ```
 */
export function createLogger(
  module: string,
  options?: { adapter?: LoggerAdapter },
): BoundLogger {
  const adapter = options?.adapter ?? getDefaultAdapter()
  return adapter.createRootLogger(module)
}
