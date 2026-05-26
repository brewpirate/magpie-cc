// Thin re-export shim. The actual implementation lives in
// {@link ./date-range-filter} which is the single source of truth for
// range-preset → SQL conversion. Kept for compatibility with existing
// callers under packages/server/lib/queries and routes that imported these
// names from `../daybucket` / `../lib/daybucket`.

export {
  dateFilterFor,
  localDayString,
  parseRange,
  type Range,
  type RangeCutoff,
  rangeCutoffFor,
  tokenUsageDateClause,
  tokenUsageOffsetDays,
} from './date-range-filter'
