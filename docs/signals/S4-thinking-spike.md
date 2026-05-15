# S4 · thinking-spike

**Weight: 1 · Confidence: medium**

## Pattern

A tool errored, and the agent's *next* thinking burst is dramatically longer than its session-average. Captures the "agent stops and thinks hard about what just went wrong" pattern — a deliberate response to failure that's worth surfacing distinct from the error itself.

## Detection

Two-pass.

**Pre-pass**: walk every assistant event, sum the bytes of all `thinking` block signatures (`content[i].signature` string length). Compute the session mean across turns that carry one. Skip the signal entirely if no thinking blocks exist.

**Main pass**: for each event with an error `tool_result`, scan forward up to `THINKING_SPIKE_LOOKAHEAD_EVENTS` (= 6) events. Take the *first* assistant event in that window that carries a thinking block. If its signature byte total exceeds `max(THINKING_SPIKE_MIN_BYTES, mean × THINKING_SPIKE_MULTIPLE)` (= max(200, mean × 2)), fire — anchored to that assistant turn.

The floor (`THINKING_SPIKE_MIN_BYTES = 200`) prevents firing on the noise floor where a tiny thinking block crosses 2× of an even tinier baseline.

## Window

`THINKING_SPIKE_LOOKAHEAD_EVENTS = 6` events after the error. Only the *first* thinking-bearing assistant event in that window is evaluated — later events would be separate reasoning bursts, outside the "immediate response to stderr" framing.

## Weight rationale

1 — same as S2. S4 is sensitive (it's deliberately a derivative signal — needs an error nearby) but the spike heuristic has more false-positive risk than S3. Calibration may bump this up if it turns out to correlate with bad outcomes.

## False positives

- **Routine post-error thinking** in a session with a low baseline (a session that does mostly tool work with little thinking): a normal-sized think after an error trips the multiplier even though there's nothing pathological about it. The `MIN_BYTES` floor mitigates but doesn't eliminate.
- **Long thinks for unrelated reasons** that happen to land within 6 events of an error: misattribution.

## False negatives

- **Thinking arrives outside the lookahead window**: a long pause + thinking 15 events later won't fire. Tunable.
- **Sessions with zero thinking content**: no baseline → signal disabled (early return). This is correct, not a bug.
- **Spike in a session whose mean is already huge** (heavy thinker): even genuinely outlier thinks may not double the mean.

## Evidence shape

```ts
{
  kind: 'thinking-spike'
  spikeBytes: number      // signature bytes on the post-error assistant turn
  baselineBytes: number   // rounded session mean, for context in the UI
}
```

## Calibration notes

The `mean × 2` multiplier and 200-byte floor are unscientific. Both should be revisited with real distributions in hand (task #30). Likely outcomes:
- Multiplier may want to move to 2.5–3× to reduce false positives on heavy-thinking sessions
- Floor may want to scale with session length or thinking activity
- Could add a "minimum baseline" gate so sessions with very low thinking activity don't fire at all

## References

- Issue [#18](https://github.com/brewpirate/helios/issues/18) catalog row S4
- Engine: `packages/core/src/struggle.ts` → `detectThinkingSpike`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S4 thinking-spike')`
