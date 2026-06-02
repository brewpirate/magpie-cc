/// <reference types="bun" />

/**
 * Returns a fresh time-ordered UUIDv7 string. Wraps `Bun.randomUUIDv7()`.
 *
 * **Why v7 over v4 (`crypto.randomUUID()`):** UUIDv7 encodes the unix-ms
 * timestamp in its first 48 bits, so IDs sort chronologically by their
 * lexical order. This gives DB primary keys better B-tree locality
 * (inserts append to the rightmost leaf instead of scattering across the
 * tree) and means `ORDER BY id` is roughly equivalent to
 * `ORDER BY created_at` without needing a separate index.
 *
 * **Tradeoff:** v7 leaks the creation timestamp inside the ID. Acceptable
 * for our internal IDs (task_id, decision_id, message_id, tag_id, etc.) —
 * the same row's `created_at` column already exposes the same information.
 * **Don't use this** for IDs that are surfaced to untrusted callers where
 * creation time should be opaque; reach for `crypto.randomUUID()` (v4)
 * in those rare cases.
 *
 * **Why the helper exists at all:** `Bun.randomUUIDv7` is a Bun-specific
 * runtime primitive. Per `bun-native-apis.md`, Bun primitives go through
 * `@magpie/core` (or its `fs` subpath) so future runtime swaps touch one
 * file rather than N callers. Also greppable: a single `randomUUIDv7()`
 * call site is easier to find than 40+ `randomUUID()` calls scattered
 * across files.
 *
 * Format example: `019e612d-b09e-7000-ac41-1cf667261bfd`. The `7` at
 * position 13 (after the third hyphen) is the version digit.
 */
export function randomUUIDv7(): string {
  return Bun.randomUUIDv7()
}
