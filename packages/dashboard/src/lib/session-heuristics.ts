/**
 * Shared heuristics for detecting in-session events from raw event/usage data.
 *
 * Centralised so the brush markers, vertical timeline, context-window card,
 * and diagnostics tile all agree on what counts as a compaction. Changing the
 * thresholds here adjusts every consumer in one step.
 */

/**
 * Minimum absolute token drop between adjacent assistant turns to flag a
 * compaction. Pairs with {@link COMPACTION_MIN_DROP_FRACTION} — both conditions
 * must hold so ordinary post-tool shrinkage doesn't false-positive.
 */
export const COMPACTION_MIN_DROP_TOKENS = 50_000

/**
 * Minimum fractional token drop relative to the prior turn (0–1). 0.4 means
 * the new turn must use ≤60% of the previous turn's tokens. Pairs with
 * {@link COMPACTION_MIN_DROP_TOKENS}.
 */
export const COMPACTION_MIN_DROP_FRACTION = 0.4
