import pino, { type Logger, type LoggerOptions } from 'pino'
import type { BoundLogger, LoggerAdapter } from '../types'

/**
 * Thin adapter over a `pino.Logger` that conforms to {@link BoundLogger}.
 * Exists so the logger interface stays portable — every method just
 * forwards to the underlying pino call with the project's
 * fields-first / message-last argument order (see hard-requirements.md
 * "Logging"). The `child()` method wraps the pino child logger in a new
 * `PinoBoundLogger` instance so child loggers also conform to the
 * project-facing interface, not raw pino.
 */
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
 * Pass `destinationFile` to write logs to a file in addition to stdout.
 * The file must be in a directory that already exists.
 *
 * @example
 * ```typescript
 * const logger = createLogger('sessions')                       // default pino → stdout
 * const logger = createLogger('sessions', {
 *   adapter: new PinoAdapter({ destinationFile: '/var/log/app.log' })
 * })
 * ```
 */
export class PinoAdapter implements LoggerAdapter {
  private readonly rootLogger: Logger

  constructor(options?: LoggerOptions & { destinationFile?: string }) {
    const { destinationFile, ...pinoOptions } = options ?? {}
    const level =
      (typeof process !== 'undefined' ? process.env.LOG_LEVEL : undefined) ??
      'info'

    if (destinationFile) {
      this.rootLogger = pino(
        { level, ...pinoOptions },
        pino.multistream([
          { stream: process.stdout, level },
          {
            stream: pino.destination({
              dest: destinationFile,
              append: true,
              sync: false,
            }),
            level,
          },
        ]),
      )
    } else {
      this.rootLogger = pino({ level, ...pinoOptions })
    }
  }

  createRootLogger(module: string): BoundLogger {
    return new PinoBoundLogger(this.rootLogger.child({ module }))
  }
}
