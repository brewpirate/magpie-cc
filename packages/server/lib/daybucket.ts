// Centralizes local-time day extraction for all observability queries.
// SQLite DATE(col, 'localtime') bucketing — using UTC would break sessions
// that span midnight in the user's timezone.

export type Range = 'today' | '7d' | '30d'

/**
 * Build a SQL clause that filters a TIMESTAMP column to the given range,
 * bucketed by local time. Returns the clause as a string the caller embeds
 * in a query template.
 *
 * The `column` argument is interpolated directly into SQL — callers must
 * pass only string literals from a controlled set (column or aliased column
 * names defined in our own schema), never user input.
 *
 * @param range - The named time window
 * @param column - Timestamp column name, optionally table-aliased (e.g. `tc.ts`)
 */
export function dateFilterFor(
  range: Range,
  column: string = 'timestamp',
): string {
  switch (range) {
    case 'today':
      return `DATE(${column}, 'localtime') = DATE('now', 'localtime')`
    case '7d':
      return `DATE(${column}, 'localtime') >= DATE('now', '-6 days', 'localtime')`
    case '30d':
      return `DATE(${column}, 'localtime') >= DATE('now', '-29 days', 'localtime')`
  }
}

/**
 * Build a SQL clause for the `token_usage.date` column over the given range.
 * Unlike the timestamp-bucket helper, this compares the column directly
 * against `DATE('now', ...)` because the sync writer already stores it as
 * a localtime day stamp — wrapping it in `DATE(col, 'localtime')` would be
 * redundant and slightly slower at scan time.
 */
export function tokenUsageDateClause(range: Range): string {
  switch (range) {
    case 'today':
      return "date = DATE('now', 'localtime')"
    case '7d':
      return "date >= DATE('now', '-6 days', 'localtime')"
    case '30d':
      return "date >= DATE('now', '-29 days', 'localtime')"
  }
}

/** Validate and coerce a query string range param */
export function parseRange(raw: unknown): Range {
  if (raw === 'today' || raw === '7d' || raw === '30d') return raw
  return '7d'
}
