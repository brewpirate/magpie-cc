/**
 * Shared SQL fragments for per-row account attribution filtering
 * (issue #306, Phase 4).
 *
 * Every page that exposes an "account" facet (TokensPage, ActivityPage,
 * sessions list) reaches the same predicate shape: filter rows whose
 * attributed account at row-time matches the requested account id. The
 * attribution itself is the `accountAtTime` lookup — the row's `account_id`
 * is whichever `account_switches` entry has the greatest `switched_at` ≤
 * the row's timestamp column.
 *
 * We extract these fragments to keep three properties true across ~15 query
 * sites:
 *
 * 1. **Index alignment.** The `idx_account_switches_switched_at ... DESC`
 *    index is built for exactly this access pattern; the predicate phrasing
 *    here is the one the planner can satisfy with an index seek instead of
 *    a scan. Hand-written sites tend to drift into shapes that look
 *    equivalent but defeat the index.
 *
 * 2. **NULL-guard semantics.** Every aggregate accepts `$account_id` as a
 *    nullable bind — passing `null` short-circuits the predicate to true so
 *    the same query handle covers "all accounts" and "one account" without
 *    a second SQL variant per site.
 *
 * 3. **Pre-attribution honesty.** Rows whose timestamp precedes the first
 *    `account_switches` entry (Phase 2 bootstrap moment) correlate to
 *    `NULL` per the project's "null is the contract for those facts" rule.
 *    The predicate accepts that gracefully — the subquery returns NULL and
 *    the comparison `NULL = $account_id` is false (SQL three-valued logic),
 *    so unattributed rows drop out of an account-filtered view, never into
 *    the wrong bucket.
 *
 * The two exported helpers differ only in which column they reference:
 * `attributedAccountForTimestamp(...)` for an otel_events-style row whose
 * timestamp column varies, `attributedAccountForSession(...)` for
 * `sessions` (anchored on `started_at`). Pass the table alias the caller's
 * query uses so the subquery binds to the right outer row.
 */

/**
 * Predicate that filters per-event rows (otel_events, etc.) by attributed
 * account. Pass the alias the outer query gives the row whose timestamp
 * column the attribution should follow. Inline at every aggregate site:
 *
 * ```ts
 * `... FROM otel_events e WHERE ${attributedAccountForTimestamp('e.timestamp')} GROUP BY ...`
 * ```
 *
 * The fragment is closed over `$account_id` — every defineQuery site that
 * uses it MUST declare `account_id: z.string().nullable()` on its own
 * params schema (consumers extend their existing `DateRangeParamsSchema`
 * or equivalent; there is no shared schema here on purpose because each
 * caller already has its own composition root).
 */
export function attributedAccountForTimestamp(timestampColumn: string): string {
  // The leading `($account_id IS NULL OR ...)` short-circuit avoids running
  // the correlated subquery at all when the operator hasn't picked an
  // account — important for the high-cardinality otel_events sites where
  // we'd otherwise issue a per-row subquery for nothing.
  return `($account_id IS NULL OR (
    SELECT account_id FROM account_switches
    WHERE switched_at <= ${timestampColumn}
    ORDER BY switched_at DESC LIMIT 1
  ) = $account_id)`
}

/**
 * Predicate that filters a sessions-row alias by attributed account using
 * the session's `started_at`. Thin wrapper over
 * {@link attributedAccountForTimestamp} so the call site reads naturally
 * for the sessions-list path.
 *
 * ```ts
 * `... FROM sessions s WHERE ${attributedAccountForSession('s')} ...`
 * ```
 */
export function attributedAccountForSession(sessionAlias: string): string {
  return attributedAccountForTimestamp(`${sessionAlias}.started_at`)
}
