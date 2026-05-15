# S3 · stderr-retry

**Weight: 2 · Confidence: strong**

## Pattern

A tool errored, and then the agent invoked the same tool name again within a few events. The retry pattern matters because S2 by itself treats "one failing call we moved past" and "an agent hammering the same broken tool repeatedly" identically — S3 catches the second.

## Detection

Two-pass. The first pass builds an index of `tool_use_id → tool_name`, since `tool_result` blocks don't carry the name directly. The second pass walks events looking for error tool_results.

For each error:
1. Resolve `tool_use_id` → `toolName` via the pre-built index
2. Scan forward up to `STDERR_RETRY_WINDOW_EVENTS` (= 8) events
3. Count `tool_use` blocks whose `name === toolName`
4. If count ≥ 1, fire one signal anchored to the error's event uuid; carry the retry count in the evidence

Each error gets at most one signal. Repeated retries within the window inflate `retriesWithinWindow` but don't multiply the score.

## Window

`STDERR_RETRY_WINDOW_EVENTS = 8` events — roughly 2 assistant turns after interleaving with user/tool_result rows. Matches the issue's "within 2 turns" spec.

## Weight rationale

2 — middle of the catalog. Fires less than raw S2 errors (every retry pattern starts from an error, but not every error has a retry), so it can earn a higher weight without dominating. Distinguishing "errored and stopped" from "errored and kept hammering" is exactly the wedge we want.

## False positives

- **Legitimate retry-after-fix**: if the agent reads the error, *fixes* the input, and retries, S3 still fires. That's noise — the retry is the right behaviour. Without semantic input analysis we can't separate the two.
- **Tool errored, agent moves to a related tool**: doesn't fire. Specifically scoped to same-tool retries.

## False negatives

- **Retry after long thinking burst (>8 events of thinking + side-channel)**: window expires before the retry. The window is in event-index space, not turn count.
- **Tool errored without `tool_use_id`**: rare but possible; the signal silently skips.

## Evidence shape

```ts
{
  kind: 'stderr-retry'
  toolName: string                // shortened in the card
  retriesWithinWindow: number     // 1+ same-name tool_use blocks within window
}
```

## Observations from real data (PR #123 visual verification)

On a 49h chirpstack session: 90 errors → 64 retries. ~70% of errors were followed by same-tool retries. Plausible: this was a session where the agent was iterating on decoder fixes with `chirpstack` running locally; failures and rebuilds dominated.

Confidence the signal is real and not just noise: 0.8. The calibration task (#30) will validate this against operator judgment.

## References

- Issue [#18](https://github.com/brewpirate/helios/issues/18) catalog row S3
- PR [#123](https://github.com/brewpirate/helios/pull/123)
- Engine: `packages/core/src/struggle.ts` → `detectStderrRetry`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S3 stderr-retry')`
