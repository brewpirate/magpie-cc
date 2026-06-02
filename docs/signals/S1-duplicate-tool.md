# S1 · duplicate-tool

**Weight: 3 · Confidence: strong**

## Pattern

The agent calls the same tool with the same input multiple times in close succession. Tight repetition like this is one of the cleanest "agent is stuck" indicators — at best, redundant work; at worst, a retry loop hammering a broken endpoint.

## Detection

Walk events. For each `tool_use` block:

- Key = `${tool_name}|${JSON.stringify(input ?? null)}`
- Maintain a per-key cluster: `{toolName, lastIndex, count, signal}`
- If a key reappears within `DUPLICATE_TOOL_WINDOW_EVENTS` (= 20) of its previous occurrence, the cluster extends and its `count` increments
- The first time a cluster's `count` reaches 2, emit a signal anchored to the cluster's first event uuid. Subsequent hits within the window mutate that signal's `calls` count (so the UI sees the final cluster size, not "2")
- If the key reappears *outside* the window, the previous cluster ends and a new one starts. The same key can fire multiple times across a session if separate retry bursts happen far apart.

## Window

`DUPLICATE_TOOL_WINDOW_EVENTS = 20` events — roughly 5 assistant turns once user/tool_result rows are interleaved. Chosen empirically; the issue's S1 spec says "within a 5-turn window". A repeat at minute 1 and another at minute 60 fires as two clusters, not one.

## Weight rationale

3 — the highest per-fire weight in the catalog. A tight retry cluster of *any* size is a single fire, so the weight has to be strong enough that one cluster moves the needle. Without that, a session with no errors but 20 tight Bash retries would score the same as a session with two unrelated errors.

## False positives

- **Pagination cursors**: if the agent walks a paginated API by reusing the same shape with bumping `offset`, the inputs differ and S1 doesn't fire. Good.
- **Re-reads of the same file during expected work**: a chunked read of one file fires S1 even when correct. Acceptable noise for v1.
- **Non-deterministic key order**: `JSON.stringify` isn't stable across implementations. Claude API outputs deterministic key order today, so this isn't biting us. A sorted-key stringifier is the fix if we see false negatives.

## False negatives

- **Same operation, slightly different input** (whitespace, ordering, equivalent flag forms) — won't fire even when the agent is clearly stuck retrying the "same" thing.
- **Whole-session dedup ignored**: by design — see the rationale in the rolling-window docstring. A repeat once an hour apart is noise, not struggle.

## Evidence shape

```ts
{
  kind: 'duplicate-tool'
  toolName: string         // shortened in the card via shortenToolName()
  inputHash: string        // the full key, used for cross-render stable identity
  calls: number            // final cluster size (mutated as the cluster grows)
}
```

## References

- Issue [#18](https://github.com/brewpirate/magpie/issues/18) catalog row S1
- Plan: `docs/plans/struggle-detection-v1.md`
- Engine: `packages/core/src/struggle.ts` → `detectDuplicateTools`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S1 duplicate-tool')`
