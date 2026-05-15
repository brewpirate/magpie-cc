# S6 · plan-mode-no-exit

**Weight: 2 · Confidence: medium**

## Pattern

The agent entered plan mode (a `plan_mode` attachment fired) but never produced a matching `plan_mode_exit` before the session ended. Either the plan never made it past discussion, the user abandoned the session mid-plan, or the agent was waiting for a confirmation that never came.

## Detection

Walk every event with `type === 'attachment'`. Count occurrences by attachment type:

- `plan_mode` → entries++
- `plan_mode_exit` → exits++

If `entries - exits > 0`, fire one signal anchored to the first `plan_mode` attachment's uuid, carrying the net unresolved count.

## Window

None — whole-session reconciliation. The signal cares about the final state, not when the entries happened.

## Weight rationale

2 — middle of the catalog. Fires at most once per session (it's a session-level state mismatch, not a per-occurrence count). A weight of 2 makes one fire equivalent to one duplicate-tool cluster but less than two — fair given how unambiguous the signal is when it does fire.

## False positives

- **Session interrupted mid-plan** for an external reason (laptop closed, network drop). The plan would have exited cleanly given time. We currently can't distinguish "abandoned" from "interrupted".
- **Permission flow accepted plan implicitly** without emitting `plan_mode_exit`: if the wire format ever changes such that some plan acceptances don't emit the exit attachment, this fires falsely. Anchor expectation to what we see today.

## False negatives

- **Agent re-entered plan mode after exiting**: nested or sequential plans are netted, so one unresolved entry in a session with 5 entries and 4 exits fires correctly. But if the agent enters → exits → enters → silently abandons, the second cycle still fires because the count is net-positive.
- **Pre-attachment-era sessions**: older JSONLs may not carry plan_mode attachments at all. Signal silently doesn't fire.

## Evidence shape

```ts
{
  kind: 'plan-mode-no-exit'
  unresolvedEntries: number   // entries - exits, always > 0 when firing
}
```

## References

- Issue [#18](https://github.com/brewpirate/helios/issues/18) catalog row S6
- Engine: `packages/core/src/struggle.ts` → `detectPlanModeNoExit`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S6 plan-mode-no-exit')`
