# S2 · tool-error

**Weight: 1 · Confidence: strong**

## Pattern

A tool returned an error result. Bare error count is the simplest possible "this is going badly" signal — it doesn't say *why* the agent is stuck, only that things are failing.

## Detection

Walk events. For each `tool_result` block where `is_error === true`, emit one signal. No deduplication, no windowing — every error counts.

The block's `content` is coerced to a short snippet for evidence display (string content → first N chars; array content → first text block; otherwise empty).

## Window

None. Whole-session count.

## Weight rationale

1 — intentionally low because S2 fires often (often dozens per session for long-running work) and we don't want it to drown out higher-confidence signals. On a 100-error session it still dominates the score, which is honest: that session was bad. Calibration may push this lower or rate-limit it; see task #30.

## False positives

- **Expected errors**: an agent running `Bash -c 'test -f foo'` to probe existence will count the failure as struggle even when behaving correctly.
- **Tool returns user-facing 4xx that the agent recovers from cleanly**: still fires. No "did the next turn handle it" gating in v1.
- **Skill loads with permission errors**: counted.

## False negatives

- **Errors hidden inside a successful `is_error: false` response**: if the tool surfaces failure in `content` text without setting the error flag, S2 won't see it. Rare but possible — e.g., older HTTP wrappers.
- **Timeouts that produce no event at all**: nothing to count.

## Evidence shape

```ts
{
  kind: 'tool-error'
  toolUseId: string | null      // joins back to the originating tool_use
  snippet: string                // up to TOOL_ERROR_SNIPPET_MAX_LENGTH (= 120) chars
}
```

The snippet shows in the card's evidence row when no duplicate-tool signal outranks it.

## References

- Issue [#18](https://github.com/brewpirate/helios/issues/18) catalog row S2 (note: the issue's S2 was *interrupted bash* via `toolUseResult.interrupted`. That field isn't surfaced through the dashboard event payload, so we downgraded to `is_error`. The downgrade is intentional and documented in the plan.)
- Plan: `docs/plans/struggle-detection-v1.md`
- Engine: `packages/core/src/struggle.ts` → `detectToolErrors`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S2 tool-error')`
