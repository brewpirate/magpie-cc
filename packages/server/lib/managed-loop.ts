import { createLogger, errorMessage, INTERVAL_MIN_MS } from '@helios/core'

/** Module logger for managed background-loop tick failures. */
const logger = createLogger('managed-loop')

/**
 * Resolves the delay (ms) before the next loop tick: the currently-configured
 * interval, floored at {@link INTERVAL_MIN_MS}. The floor is the footgun guard
 * — a mistaken tiny (or zero) configured interval can never turn a loop into a
 * CPU-pinning busy-spin. Exported separately so the clamp + re-read behaviour
 * is unit-testable without real timers.
 *
 * @param getIntervalMs - read the *current* configured interval; called fresh
 *   each tick so a saved config change reschedules the next cycle (live
 *   reschedule), which a fixed `setInterval` delay cannot do.
 */
export function resolveLoopDelayMs(getIntervalMs: () => number): number {
  return Math.max(INTERVAL_MIN_MS, getIntervalMs())
}

/** Options for {@link scheduleManagedLoop}. */
export interface ManagedLoopOpts {
  /** Short name for log context when a tick throws. */
  name: string
  /** Returns the current desired interval (ms); re-read each cycle for live reschedule. */
  getIntervalMs: () => number
  /** The work to run each cycle. Errors are caught and logged, never crashing the loop. */
  tick: () => void | Promise<void>
}

/**
 * Runs `tick` on a self-rescheduling timer whose delay is re-read from
 * `getIntervalMs` every cycle (so an operator's saved interval change takes
 * effect on the next tick, no restart). Keeps the two defensive properties of
 * the background loops it replaces (see `async-patterns.md`): an overlap guard
 * so a slow tick is skipped rather than stacked, and a swallow-and-log catch so
 * a thrown tick never crashes the server. The first tick fires after one
 * interval, matching the previous `setInterval` behaviour.
 */
export function scheduleManagedLoop(opts: ManagedLoopOpts): void {
  const { name, getIntervalMs, tick } = opts
  let running = false
  const runOnce = async (): Promise<void> => {
    if (!running) {
      running = true
      try {
        await tick()
      } catch (error) {
        logger.warn(
          { loop: name, error: errorMessage(error) },
          'managed loop tick failed',
        )
      } finally {
        running = false
      }
    }
    setTimeout(() => {
      void runOnce()
    }, resolveLoopDelayMs(getIntervalMs))
  }
  setTimeout(() => {
    void runOnce()
  }, resolveLoopDelayMs(getIntervalMs))
}
