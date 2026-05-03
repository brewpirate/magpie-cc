/**
 * Call-site logger interface returned by {@link createLogger}. All methods
 * follow pino's `(bindings, message)` convention so structured context is
 * always present in the log record rather than interpolated into the message.
 */
export interface BoundLogger {
  debug(bindings: Record<string, unknown>, message: string): void
  info(bindings: Record<string, unknown>, message: string): void
  warn(bindings: Record<string, unknown>, message: string): void
  error(bindings: Record<string, unknown>, message: string): void
  /** Returns a child logger that merges `bindings` into every subsequent record. */
  child(bindings: Record<string, unknown>): BoundLogger
}

/**
 * Backend adapter that {@link createLogger} delegates to. Implement this
 * interface to wire in pino, winston, or any other logging library.
 *
 * @example
 * ```typescript
 * const adapter: LoggerAdapter = {
 *   createRootLogger: (module) => new PinoBoundLogger(pino().child({ module }))
 * }
 * ```
 */
export interface LoggerAdapter {
  /** Creates a root logger scoped to the given module name. */
  createRootLogger(module: string): BoundLogger
}
