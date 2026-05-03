import type { BoundLogger, LoggerAdapter } from '../types'

/**
 * Minimal subset of the Winston logger interface required by this adapter.
 * Defined locally so that winston is not a compile-time dependency of `@helios/core`.
 * The caller creates the winston logger and passes it in.
 */
export interface WinstonLike {
  debug(message: string, meta?: Record<string, unknown>): void
  info(message: string, meta?: Record<string, unknown>): void
  warn(message: string, meta?: Record<string, unknown>): void
  error(message: string, meta?: Record<string, unknown>): void
  child(options: Record<string, unknown>): WinstonLike
}

class WinstonBoundLogger implements BoundLogger {
  constructor(private readonly winstonLogger: WinstonLike) {}

  debug(bindings: Record<string, unknown>, message: string): void {
    this.winstonLogger.debug(message, bindings)
  }

  info(bindings: Record<string, unknown>, message: string): void {
    this.winstonLogger.info(message, bindings)
  }

  warn(bindings: Record<string, unknown>, message: string): void {
    this.winstonLogger.warn(message, bindings)
  }

  error(bindings: Record<string, unknown>, message: string): void {
    this.winstonLogger.error(message, bindings)
  }

  child(bindings: Record<string, unknown>): BoundLogger {
    return new WinstonBoundLogger(this.winstonLogger.child(bindings))
  }
}

/**
 * Logger adapter backed by an existing winston logger. Winston itself is NOT a
 * dependency of `@helios/core` — install and configure it in your own package,
 * then pass the instance here.
 *
 * Note: winston's argument order is `(message, meta)` whereas {@link BoundLogger}
 * uses pino's `(bindings, message)`. This adapter normalises the difference.
 *
 * @example
 * ```typescript
 * import winston from 'winston'
 * const winstonLogger = winston.createLogger({ transports: [new winston.transports.Console()] })
 * const logger = createLogger('sessions', { adapter: new WinstonAdapter(winstonLogger) })
 * ```
 */
export class WinstonAdapter implements LoggerAdapter {
  constructor(private readonly winstonLogger: WinstonLike) {}

  createRootLogger(module: string): BoundLogger {
    return new WinstonBoundLogger(this.winstonLogger.child({ module }))
  }
}
