---
trigger_phrase:
  haiku: "code quality enforcement ratchet"
  opus: "broken windows codebase quality ratchet"
  sonnet: "broken windows code quality ratchet"
---

# Broken Windows

## Enforcement

This is a meta-rule — it directs agents to fix violations of *other* rules whenever they're encountered. Each "broken window" is gated by its own rule's enforcement: biome / tsc / knip / one of the duplication or discipline scanners / review.

review-only — the meta-decision "is this a window I should fix now, file a follow-up for, or leave alone?"

## The Principle

Every agent owns codebase quality. If you encounter something broken — fix it. No "pre-existing issue" dismissals. No "out of scope" hand-waving. The ratchet only turns one direction: cleaner.

## What Counts as a Broken Window

Fix these when you encounter them, even if they are unrelated to your primary task:

- **Test failures** — any test that was passing before your changes must still pass after. If you find a pre-existing failing test, fix it.
- **Type errors** — `tsc --noEmit` must produce zero errors. Fix any you find.
- **Lint/format violations** — Biome violations (`bun run lint`, `bun run format`) must be resolved.
- **`console.*` in non-exempt files** — replace with `createLogger()` (see `hard-requirements.md` for exemptions).
- **Incorrect error handling** — raw `Error` throws, untyped catches, missing `toError()` wrapping.
- **Dead code** — commented-out blocks, unused variables, unreachable branches. Delete them.
- **TSDoc violations** — missing or wrong-format doc comments on exported symbols.
- **Options object violations** — 3+ positional params on a function you touched (see `options-objects.md`).
- **Hardcoded magic numbers** — numeric literals that should be config values.
- **`react-doctor` regressions** — score must not drop below 97/100 after frontend changes.

## What Does NOT Count

Do not treat these as broken windows — they are architectural decisions or planned work:

- Functionality you disagree with but that works correctly and has tests
- Missing features that weren't in scope for the original ticket
- Subjective style choices not covered by an explicit rule
- Performance improvements that aren't causing observable problems
- Code in files you haven't read and aren't touching

## Response Protocol

When you find a broken window mid-task:

1. **Note it** — identify the issue before fixing it
2. **Fix it** — apply the smallest correct fix; don't refactor surrounding code opportunistically
3. **Verify it** — confirm the fix doesn't introduce new issues (run the relevant check)
4. **Continue** — return to your primary task

If fixing the broken window would require more than ~15 minutes of work or touch more than 3 unrelated files, create a new barf issue for it instead and continue your primary task. This prevents scope explosion while preserving the ratchet.

## Inline Duplication Check

Before writing an expression that computes a derived value (path resolution, string formatting, config lookups), **grep for the pattern first**. If the same expression already exists in 2+ files, there should be a helper — use it. If there isn't one and you're about to create occurrence #3, extract a helper *now* instead of adding another inline copy.

The cost of one grep before writing is negligible. The cost of 20 inline copies when the pattern changes is not.

### Duplication Scanner

`bun scripts/detect-duplication.ts` scans for repo-specific repeated patterns and runs automatically in pre-commit and CI. The repo is currently at zero hits — any new occurrence #3 of a tracked pattern is a CI failure, not a warning.

Pass a custom regex to probe a pattern you suspect:

```bash
bun scripts/detect-duplication.ts                              # known patterns
bun scripts/detect-duplication.ts 'resolve\(\w+, config\.\w+\)'  # custom pattern
```

When you find a real duplication and consolidate it (e.g. extract a helper), add the inline pattern to `KNOWN_PATTERNS` in the script so the gate keeps catching the regression.

If you're porting `detect-duplication.ts` (or any other tool) from a sister repo — read `docs/barf-port-retarget.md` first. The checklist exists because the same retarget bug has shipped three times.

## Conflict with Primary Task

Broken window fixes come **after** the primary task is functionally complete, not before. Do not let cleanup block delivery. Order:

1. Complete primary task
2. Run `bun run check-all` and `bun test`
3. Fix any broken windows surfaced by those checks
4. Re-run checks to confirm clean state
