# S10 · cache-read-dropoff (DROPPED 2026-05-15)

**Status**: dropped per issue #128 · **Original weight**: 1

> **Why dropped**: 0 fires across 78 signaled sessions in the 30-day pre-eval (PR #127). The strict "shrinks turn-over-turn across 3+ consecutive turns" pattern doesn't appear in real session data — cache reads zigzag rather than strictly slide. Doc preserved here as history; the detector was removed from the engine. If a future calibration finds evidence the pattern exists with a more tolerant rule (e.g. "shrinks > X% across 5 turns" instead of strict consecutive shrinkage), restore from git history and recalibrate.

---

**Original spec follows.**

**Weight: 1 · Confidence: medium**

## Pattern

`cache_read_input_tokens` shrinks strictly turn-over-turn across three or more consecutive assistant turns. Falling cache reads usually mean the prior context the cache had warmed up against is no longer being referenced — system prompt regenerated, model swapped, or the conversation was compacted away from where the cache was warm.

The session may continue, but it's "lost its place" in a measurable way.

## Detection

Walk events. For each assistant turn with a numeric `message.usage.cache_read_input_tokens`:

- If the current value < previous value: extend the current shrink run
- Otherwise: if the run was ≥ `CACHE_DROPOFF_MIN_RUN` (= 3), fire one signal for the span; reset the run

After the walk, if a trailing run hit the threshold, fire (catches dropoffs that run to session end).

The signal anchors to the *first low-and-shrinking* turn's uuid. The evidence carries the run length and the final `cache_read_input_tokens` value at the bottom of the slide.

## Window

No rolling window — contiguous-run detection. A break (equal or rising read) ends the run.

## Weight rationale

1 — same as S2 and S7. The signal correlates with structural session changes that may or may not be struggle: a compaction in the middle of a working session is sometimes recovery, sometimes the start of confusion. Modest weight is honest about this ambiguity.

## False positives

- **Natural cache decay**: as a session ages, prompt cache TTL may expire and reads drop legitimately. Not struggle, but indistinguishable from this signal.
- **Model swap mid-session**: switches to a different model invalidate the cache. Fires once during the transition.
- **Single-shot Q&A sessions**: short sessions where each turn is independent have low and shrinking cache reads naturally; the signal would mis-fire if the session had enough turns.

## False negatives

- **Step-down then plateau**: cache read shrinks for 2 turns, holds, then shrinks again. Two short runs, neither hits the threshold.
- **Sessions without prompt caching** (older models, custom configs): `cache_read_input_tokens` is absent — signal silently skips.

## Evidence shape

```ts
{
  kind: 'cache-read-dropoff'
  consecutiveTurns: number    // length of the shrink run
  lastCacheRead: number       // tokens at the bottom of the slide
}
```

## Calibration notes

Three turns is the issue's spec but might be too sensitive in practice. Real long sessions probably show natural cache fluctuation that occasionally lines up as a 3-turn shrink without being meaningful. Pairing this signal with S2/S3 in the correlation analysis (#30) is the way to validate it.

Could also tighten to "shrinks by ≥ X tokens per turn" instead of "any shrink" — strict monotonic decrease catches noise.

## References

- Issue [#18](https://github.com/brewpirate/magpie/issues/18) catalog row S10
- Engine: `packages/core/src/struggle.ts` → `detectCacheReadDropoff`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S10 cache-read-dropoff')`
