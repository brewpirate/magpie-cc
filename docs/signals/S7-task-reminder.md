# S7 · task-reminder

**Weight: 1 · Confidence: medium**

## Pattern

Claude Code emits `task_reminder` attachments to nudge the agent when it has pending tasks left unresolved. Repeated reminders within a single session mean the agent is being told *more than once* to come back to a task — a sign that it's losing the thread of its own work.

## Detection

Walk events with `type === 'attachment'`. Count `attachment.type === 'task_reminder'`. If the total reaches `TASK_REMINDER_MIN_FIRES` (= 2), fire once anchored to the first reminder's uuid, carrying the total count as evidence.

## Window

None — whole-session count. A single reminder is normal noise (the system can fire one early in a session to set context); two or more is the signal that's worth surfacing.

## Weight rationale

1 — same as S2. Reminders happen often in healthy long sessions where the agent is steadily working through a task list; a heavy weight here would dominate. The fire count itself carries the magnitude (61 reminders looks very different from 2), but the score contribution stays modest.

## False positives

- **Long sessions with deliberate task lists**: an agent grinding through 20 TaskUpdate calls will see reminders fired repeatedly. The session is not stuck; it's just long.
- **Skill loads that reset task context**: every skill load that re-injects reminders inflates the count even when the agent is making progress.

## False negatives

- **Reminders surfaced in a different attachment shape**: if Claude Code ever renames the attachment type, the signal silently goes to zero. Watch in dev.
- **Sessions below `TASK_REMINDER_MIN_FIRES`**: by design — single reminders are noise, not signal.

## Evidence shape

```ts
{
  kind: 'task-reminder'
  fires: number               // total reminder count in the session
}
```

## Calibration notes

`TASK_REMINDER_MIN_FIRES = 2` is the issue's spec. Realistically this may need to be ≥ 5 once we see the distribution — task_reminder fires are surprisingly common in healthy long sessions (the probe session had 61). Calibration task (#30) covers this.

## References

- Issue [#18](https://github.com/brewpirate/helios/issues/18) catalog row S7
- Engine: `packages/core/src/struggle.ts` → `detectTaskReminder`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S7 task-reminder')`
