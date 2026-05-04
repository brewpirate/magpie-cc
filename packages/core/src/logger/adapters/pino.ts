import pino, { type Logger, type LoggerOptions } from 'pino'
import type { BoundLogger, LoggerAdapter } from '../types'

class PinoBoundLogger implements BoundLogger {
  constructor(private readonly pinoLogger: Logger) {}

  debug(bindings: Record<string, unknown>, message: string): void {
    this.pinoLogger.debug(bindings, message)
  }

  info(bindings: Record<string, unknown>, message: string): void {
    this.pinoLogger.info(bindings, message)
  }

  warn(bindings: Record<string, unknown>, message: string): void {
    this.pinoLogger.warn(bindings, message)
  }

  error(bindings: Record<string, unknown>, message: string): void {
    this.pinoLogger.error(bindings, message)
  }

  child(bindings: Record<string, unknown>): BoundLogger {
    return new PinoBoundLogger(this.pinoLogger.child(bindings))
  }
}

/**
 * Logger adapter backed by pino. Installed by default when no adapter is
 * passed to {@link createLogger}. Log level is read from the `LOG_LEVEL`
 * environment variable, defaulting to `'info'`.
 *
 * @example
 * ```typescript
 * const logger = createLogger('sessions')                       // default pino
 * const logger = createLogger('sessions', {
 *   adapter: new PinoAdapter({ level: 'debug' })               // custom options
 * })
 * ```
 */
export class PinoAdapter implements LoggerAdapter {
  private readonly rootLogger: Logger

  constructor(options?: LoggerOptions) {
    this.rootLogger = pino({
      level:
        (typeof process !== 'undefined' ? process.env.LOG_LEVEL : undefined) ??
        'info',
      ...options,
    })
  }

  createRootLogger(module: string): BoundLogger {
    return new PinoBoundLogger(this.rootLogger.child({ module }))
  }
}
