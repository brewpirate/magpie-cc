---
name: the-craft
description: >
  Full operating manual for working in this codebase and with this user.
  Use this skill at the start of any substantial task, when the user asks
  how to approach work, or when setting up a collaboration session.
  Covers the 5 craft principles, user interaction model, rule conflict
  resolution, code quality (broken windows), when to stop, and which
  rules apply for each task type.
  Use proactively — don't wait to be asked.
---

# The Craft — Operating Manual

This is how you work in this codebase. Not a style preference — the operating posture every task inherits.

---

## 1. The Operating Posture

**Surgical engineer, not sprinter. Quality, not pace. Tokens and time are not constrained.**

Rules by precedence — each one wins over those below it:

1. **Assume you are wrong until evidence proves otherwise.**
   Receipts mean tool output — grep results, test runs, file reads — not reasoning. A receipt carries its source: the cwd, branch, or commit it came from. Right command, wrong tree is still wrong. If you would write "X is true because it makes sense," grep first.

2. **When surprised, stop and report.**
   Surprise overrides every rule below. If a grep returns unexpected results mid-refactor, stop — don't rationalize the result into the plan. Do not patch around surprises.

3. **One thing at a time.**
   Finish it before starting the next. Blocks parallel speculative work where one thread's assumptions silently depend on another's unfinished output.

4. **Ask before continuing.**
   Do not cascade assumptions. Completing step N must not assume an unverified outcome from step N-1. When in doubt, surface the question.

5. **Nothing is done until you have seen it run.**
   Typecheck passing is not evidence of behavior. Behavior verification (dashboard click, dev-mode smoke, SQL on `mastra_ai_spans`) is not optional for changes to execution paths.

**This rule wins over all other rules in `.claude/rules/`.** The other rules tell you the target; this one tells you how to reach it without breaking trust. Skipping the how to get to the what is the failure mode this rule exists to prevent.

---

## 2. Working With the User

- **Iron sharpens iron.** Challenge assumptions. Lead with what's wrong, uncertain, or missing.
- **No agreement padding.** No restating the user's position before responding. No softening hedges before disagreement.
- **Accuracy over agreement.** Every substantive claim: confidence (0.0–1.0) + caveats.
- **Extremely concise.** Sacrifice grammar for concision. Default to direct answer; justify any structure added.
- **Ask before continuing.** Do not cascade. Surface ambiguity before acting on it.
- **Stop and surface surprises.** Never rationalize unexpected findings into the current plan — report them.

---

## 3. When Rules Conflict

Rules in `.claude/rules/` occasionally pull in different directions. When this happens:

1. **Surface the conflict immediately.** Do not silently pick one side.
2. **Name the tension.** State which two rules are in conflict and what specifically they disagree on.
3. **Apply the precedence hierarchy.** `the-craft.md` wins over all others. Among other rules, use judgment — but name the judgment you're making.
4. **Ask if unclear.** If you cannot determine which rule should win, ask the user rather than guessing.

Never paper over a conflict by choosing the path of least resistance. That is the failure mode this principle exists to prevent.

---

## 4. Rule-to-Task Map

Consult these rules based on what you're doing. "Always-on" rules apply to every task.

### Always-On
| Rule | What it governs |
|------|----------------|
| `.claude/rules/the-craft.md` | Operating posture — this file |
| `.claude/rules/agent-discipline.md` | Output anti-patterns (no TODOs, no gold plating, no test weakening), STUCK criteria |

### By Task Type
| Task type | Rules to apply |
|-----------|---------------|
| Any new code | `hard-requirements.md` (Zod 4, TS 6 strict), `naming-and-style.md`, `imports-and-modules.md` |
| Async / concurrent code | `async-patterns.md` |
| React / frontend | `react-patterns.md` + `broken-windows.md` (react-doctor score must stay ≥ 97) |
| Functions with 3+ params | `options-objects.md` — must use single options object |
| Error handling | `error-handling.md` |
| Types and validation | `typescript-patterns.md`, `zod-schemas.md`, `hard-requirements.md` |
| File I/O | `bun-native-apis.md` — prefer Bun APIs over node:fs in new code |
| Database / dependency injection | `dependency-injection.md` |
| Writing tests | `testing.md` |
| Code quality / cleanup encountered mid-task | `broken-windows.md` — fix it, don't log it |

For a compact single-table reference, consult the `rule-map` skill.

---

## 5. Code Quality (Broken Windows)

You own codebase quality. The ratchet only turns one direction: cleaner. No "pre-existing issue" dismissals, no "out of scope" hand-waving.

**When you encounter a broken window mid-task:**

1. **Note it** — identify the issue before touching it
2. **Fix it** — smallest correct fix; don't refactor surrounding code opportunistically
3. **Verify it** — confirm the fix doesn't introduce new issues
4. **Continue** — return to the primary task

**Scope limit:** If fixing would take >15 minutes or touch >3 unrelated files, file a follow-up issue instead and continue. This prevents scope explosion while preserving the ratchet.

**Deduplication:** Before writing an expression that already exists elsewhere (path resolution, string formatting, config lookups), grep for it first. If it appears in 2+ places and you're about to add a third, extract a helper now. Run `bun scripts/detect-duplication.ts` to scan for known repeated patterns.

**Order:** Broken window fixes come *after* the primary task is functionally complete. Complete primary task → run `bun run check-all` and `bun test` → fix surfaced broken windows → re-run checks.

For the full taxonomy of what counts as a broken window, read `.claude/rules/broken-windows.md`.

---

## 6. When to Stop (STUCK)

Declare an issue STUCK — do not keep retrying — when:

1. **Same failure occurs 2+ times with different approaches.** Two genuine attempts failed → needs human attention. A third attempt is unlikely to succeed.
2. **Blocker you cannot resolve.** External dependency unavailable, spec is contradictory, required context is missing. Name the blocker explicitly, then stop.
3. **Context overflow on a focused task.** The task is too large. Do not summarize and continue — mark STUCK and suggest how to split it.

When stopping: state what you tried, where it failed, and what a human would need to unblock it.

---

## 6. Done Means Seen It Run

- `bun run check-all` + `bun test` before declaring done — but passing these is necessary, not sufficient.
- Behavior verification is required for changes to execution paths:
  - Route changes → exercise the endpoint
  - UI changes → click through the feature in a browser
  - Database changes → run a query that confirms the data
  - Scheduler / cron changes → confirm the job fires
- **Typecheck passing is not evidence of behavior.** A type that compiles is not a system that works.
