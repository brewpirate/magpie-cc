import { PinoAdapter } from './adapters/pino'
import type { BoundLogger, LoggerAdapter } from './types'

export { PinoAdapter } from './adapters/pino'
export type { BoundLogger, LoggerAdapter }

/**
 * Process-wide singleton logger adapter. Lazily constructed by
 * {@link getDefaultAdapter} so loading this module doesn't allocate a Pino
 * instance for callers that intend to replace it via
 * {@link setDefaultAdapter} (which is what `index.ts` does at server
 * startup to add a file destination).
 */
let defaultAdapter: LoggerAdapter | undefined

/**
 * Lazy accessor for {@link defaultAdapter}. First call constructs a
 * {@link PinoAdapter} with default settings; subsequent calls return the
 * existing instance unless {@link setDefaultAdapter} has replaced it.
 */
function getDefaultAdapter(): LoggerAdapter {
  if (defaultAdapter === undefined) {
    defaultAdapter = new PinoAdapter()
  }
  return defaultAdapter
}

/**
 * Replaces the process-wide default logger adapter. All loggers created by
 * {@link createLogger} (without an explicit `adapter` override) will delegate
 * to this new adapter on their next call.
 *
 * Call this at server startup, before the first log line is emitted, to wire
 * in a {@link PinoAdapter} configured with a file destination.
 *
 * @param adapter - The new default adapter
 */
export function setDefaultAdapter(adapter: LoggerAdapter): void {
  defaultAdapter = adapter
}

/**
 * Cache of `module → BoundLogger` per adapter instance. WeakMap-keyed by
 * adapter so that replacing the default adapter via
 * {@link setDefaultAdapter} drops the old cache implicitly — the old
 * adapter becomes unreachable, GC eventually reclaims its entry, and no
 * stale logger references point at the dead adapter.
 *
 * The two-level shape (adapter → module → logger) means a single module
 * name yields different logger instances across adapter swaps, which is
 * what we want: each adapter's logger carries adapter-specific state.
 */
const adapterLoggerCache = new WeakMap<
  LoggerAdapter,
  Map<string, BoundLogger>
>()

/**
 * Returns a cached {@link BoundLogger} for `(module, adapter)`, creating
 * one via the adapter's `createRootLogger` if not yet cached. The proxy
 * loggers returned by {@link createLogger} call this on every log line
 * with the current default adapter — cheap because the WeakMap+Map lookup
 * is O(1) and the cache hit rate is effectively 100% after warmup.
 */
function resolveAdapterLogger(
  module: string,
  adapter: LoggerAdapter,
): BoundLogger {
  let moduleMap = adapterLoggerCache.get(adapter)
  if (moduleMap === undefined) {
    moduleMap = new Map()
    adapterLoggerCache.set(adapter, moduleMap)
  }
  let logger = moduleMap.get(module)
  if (logger === undefined) {
    logger = adapter.createRootLogger(module)
    moduleMap.set(module, logger)
  }
  return logger
}

/**
 * Creates a structured logger scoped to the given module name. Uses the
 * {@link PinoAdapter} by default; pass a custom adapter to switch backends.
 *
 * The returned logger is a lightweight proxy — it resolves the actual pino
 * logger on each call using the current default adapter. This means calling
 * {@link setDefaultAdapter} after module initialization (e.g. at server
 * startup to add a file destination) takes effect immediately on all existing
 * loggers, even ones created at module scope.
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
  const fixedAdapter = options?.adapter

  // If a fixed adapter was passed, return a direct logger (no proxy needed).
  if (fixedAdapter) {
    return fixedAdapter.createRootLogger(module)
  }

  // Return a proxy that delegates to the *current* default adapter on every
  // call. This lets setDefaultAdapter() take effect on already-created loggers.
  return {
    debug(bindings: Record<string, unknown>, message: string): void {
      resolveAdapterLogger(module, getDefaultAdapter()).debug(bindings, message)
    },
    info(bindings: Record<string, unknown>, message: string): void {
      resolveAdapterLogger(module, getDefaultAdapter()).info(bindings, message)
    },
    warn(bindings: Record<string, unknown>, message: string): void {
      resolveAdapterLogger(module, getDefaultAdapter()).warn(bindings, message)
    },
    error(bindings: Record<string, unknown>, message: string): void {
      resolveAdapterLogger(module, getDefaultAdapter()).error(bindings, message)
    },
    child(bindings: Record<string, unknown>): BoundLogger {
      return resolveAdapterLogger(module, getDefaultAdapter()).child(bindings)
    },
  }
}
