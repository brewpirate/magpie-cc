import { PinoAdapter } from './adapters/pino'
import type { BoundLogger, LoggerAdapter } from './types'

export type { BoundLogger, LoggerAdapter }
export { PinoAdapter } from './adapters/pino'
export { WinstonAdapter, type WinstonLike } from './adapters/winston'

const DEFAULT_ADAPTER: LoggerAdapter = new PinoAdapter()

/**
 * Creates a structured logger scoped to the given module name. Uses the
 * {@link PinoAdapter} by default; pass a custom adapter to switch backends.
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
  const adapter = options?.adapter ?? DEFAULT_ADAPTER
  return adapter.createRootLogger(module)
}
