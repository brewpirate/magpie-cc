# S5 · output-collapse

**Weight: 2 · Confidence: medium**

## Pattern

Three or more consecutive assistant turns each producing fewer than 50 output tokens. Sustained short responses while the session is otherwise active suggest the agent has nothing meaningful to say but keeps cycling — exhausted of ideas, blocked, or stuck in a thinking-only mode.

## Detection

Walk events. For each event with `message.role === 'assistant'` and a numeric `message.usage.output_tokens`:

- If `output_tokens < OUTPUT_COLLAPSE_TOKEN_THRESHOLD` (= 50): extend the current low-run, increment `runLength`, capture `lastTokens`
- Otherwise: if the run was ≥ `OUTPUT_COLLAPSE_MIN_RUN` (= 3), fire one signal for the just-closed span; reset
- After the walk: if the trailing run is ≥ MIN_RUN, fire (catches collapses that run to session end)

One signal per collapse span, anchored to the first low turn's uuid.

## Window

No rolling window — this is contiguous-run detection. The run breaks at the first turn that exceeds the threshold.

## Weight rationale

2 — same as S3. Distinct collapse spans are rare in healthy sessions; firing once is meaningful. Multiple separate spans (run, break, run again) score linearly, which is honest about repeated stalls.

## False positives

- **Quick acknowledgement turns**: short "ok" or "done" responses near session end can chain into a 3-turn run that fires even though the agent is wrapping up correctly.
- **Tool-only turns**: a turn that's just `tool_use` blocks with no text can have low `output_tokens` even though the agent is making progress. The threshold may need to discriminate text-output vs tool-output tokens — track in calibration.
- **Compact turns by design**: a session with terse instructions ("just give me 3 bullets") can chain low-output turns without struggle.

## False negatives

- **Long thinking + short text**: a turn with heavy thinking that produces ~60-80 tokens of text doesn't trip the threshold even though the agent is clearly grinding. S4 (thinking-spike) is the complementary signal.
- **Mixed sequence**: low, low, high, low, low → no run reaches 3. Two two-turn low runs are invisible.

## Evidence shape

```ts
{
  kind: 'output-collapse'
  consecutiveTurns: number       // length of the low-output run
  lastOutputTokens: number       // the lowest turn's count, for the display string
}
```

## References

- Issue [#18](https://github.com/brewpirate/helios/issues/18) catalog row S5
- Plan: `docs/plans/struggle-detection-v1.md`
- Engine: `packages/core/src/struggle.ts` → `detectOutputCollapse`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S5 output-collapse')`
