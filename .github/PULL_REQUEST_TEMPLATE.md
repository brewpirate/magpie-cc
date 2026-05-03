<!--
PR template 
-->

## Summary

Closes #<!-- issue number -->

<!-- 1-3 bullets on what this PR changes and why. Reference specific files
or systems if it helps reviewers orient quickly. -->

-
-

## Acceptance Criteria Status

<!--
Copy the acceptance criteria checklist from the linked issue. Check items
that are complete in this PR. Leave items unchecked if they're being deferred
to a follow-up PR (and explain in the Notes section).
-->

-
-

## Verification Performed

<!--
What you actually ran to verify this works. Be specific. "Tests pass" is not
enough — say which command, what result, and any runtime checks performed.

Examples:
- `bun run check` — zero errors
- `bun test` — 1420 pass, 0 fail
- Ran plan on issue #6 via dashboard — agent streamed text to dashboard, plan file written, traces visible in mastra_ai_spans
- Curl test: `curl -N -X POST .../run/triage` — got SSE stream with expected events
-->

-
-

## Verification Deferred

<!--
Anything you couldn't verify in this environment. Be honest. The reviewer
needs to know what's been confirmed vs. what's still a guess.

Examples:
- Could not test Sentry exporter without a valid SENTRY_DSN
- Did not verify behavior with Ollama unavailable (no Ollama installed locally)
-->

-

## Notes for Reviewer

<!--
Anything reviewer agent or a human reviewer should pay extra attention to:
- Subtle behavior changes
- Patterns introduced that should be applied elsewhere
- Risks or trade-offs
- Follow-up issues that should be created
-->

-

---

<!--
Reminders before requesting review:
- [ ] Pre-commit hook ran (format, lint, type, test)
- [ ] CI is green
- [ ] No `[DEBUG-*]` traces or TODO comments left behind
- [ ] No imports from `_legacy/` in new code
- [ ] Did not weaken or skip tests
- [ ] If this changed agent or workflow behavior, ran the affected stage end-to-end
-->
