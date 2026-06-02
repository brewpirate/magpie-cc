# S19 · time-gap

**Weight: 2 · Confidence: medium**

## Pattern

An assistant turn issues a `tool_use`, and the next user record arrives more than `TIME_GAP_THRESHOLD_SECONDS` (= 30) later. Long wall-clock gaps suspend forward progress. They usually mean one of:

- A slow tool (a Bash command blocked, a network call timed out)
- The user walked away from an `AskUserQuestion`
- A subagent dispatch took a long time to return

The session was *waiting*, not *working*. That's worth surfacing on the triage list.

## Detection

Walk events. For each assistant event with `ts_ms` and at least one `tool_use` block in its content:

1. Capture the first tool's `name`
2. Walk forward until the next `user` role event with a `ts_ms`
3. If `next.ts_ms - this.ts_ms >= 30_000ms`, fire — carry the tool name and gap in seconds

One signal per qualifying gap. No deduplication.

## Window

None — every gap that crosses the threshold fires its own signal. A session with three 60-second gaps fires three times.

## Weight rationale

2 — same as S3 and S5. The signal is content-blind (no semantic check) but the threshold is conservative (30s is genuinely long for interactive work), so each fire carries real signal.

## False positives

- **Genuinely slow tools that aren't struggle**: a build that legitimately takes 2 minutes is doing the right thing. Fires anyway.
- **Plan-mode dialogues**: agent issues a tool_use, user reads, decides, replies — easily 30s+ on substantive plans. Currently indistinguishable from a stall.
- **Long-running subagents**: dispatching a Task agent and waiting for it counts as a gap.

These are real noise sources. The calibration task (#30) will surface whether they dominate.

## False negatives

- **Events without `ts_ms`**: the engine's input type makes `ts_ms` optional; if the source doesn't carry it, the signal silently skips that event.
- **Tool_use immediately followed by another tool_use** (with no user record between): doesn't pattern-match the spec; if the agent goes async on multiple tools, only the last one's wait counts.

## Evidence shape

```ts
{
  kind: 'time-gap'
  toolName: string | null      // the first tool in the gap-causing tool_use block, or null
  gapSeconds: number           // rounded integer seconds
}
```

## Calibration notes

The 30-second threshold is from the issue's spec. Likely needs tuning:
- **Too low**: every Bash that takes a minute counts. May want 60s or 120s for "real" stalls.
- **Tool-aware threshold**: `Bash` is allowed to take longer than `Read`; subagent dispatches should have their own bar. Probably the next iteration once we have data.

Worth pairing with S2/S3 in calibration analysis — gaps that *coincide* with errors are likely the most diagnostic, while gaps without errors are often just slow tools.

## References

- Issue [#18](https://github.com/brewpirate/magpie/issues/18) catalog row S19
- Engine: `packages/core/src/struggle.ts` → `detectTimeGap`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S19 time-gap')`
