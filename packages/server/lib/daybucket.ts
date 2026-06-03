// Thin re-export shim. The actual implementation lives in
// {@link ./date-range-filter} which is the single source of truth for
// range-preset → SQL conversion. Kept for compatibility with existing
// callers under packages/server/lib/queries and routes that imported these
// names from `../daybucket` / `../lib/daybucket`.

// `localDayString` is the cross-boundary local-day key — it now lives in
// `@magpie/core` so the dashboard can share the exact same implementation; the
// rest of the range-preset → SQL surface stays in `./date-range-filter`.
export { localDayString } from '@magpie/core'
export {
  dateFilterFor,
  parseRange,
  type Range,
  type RangeCutoff,
  rangeCutoffFor,
  tokenUsageOffsetDays,
} from './date-range-filter'
