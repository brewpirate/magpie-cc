# S20 · rare-command

**Weight: 2 · Confidence: medium**

## Pattern

The agent reaches for tools that don't appear in normal work — `git reflog`, `git fsck`, `kill -9`, `pip install --force-reinstall`, `strace`, `rm -rf node_modules`. The signal isn't any one command; it's **vocabulary expansion under pressure**. When the agent's tool-call distribution suddenly broadens into the long tail of recovery/archaeology/desperation tooling, that's a struggle indicator distinct from any other axis in the catalog.

This signal subsumes several special cases that were considered separately during brainstorm:
- frequent stashing
- revert / reset patterns after commit
- process-kill cascades
- dependency-thrash (`--force-reinstall`, `--legacy-peer-deps`)

All are instances of the same principle. One detector catches the family.

## Detection

Walk events. For each `Bash` tool_use's `input.command`, test against `RARE_COMMAND_PATTERNS` — a hand-curated list of `(regex, family)` pairs. Each command is counted at most once even if it matches multiple patterns (a `git stash && rm -rf node_modules` line is one hit, not two).

If total matches ≥ `RARE_COMMAND_MIN_MATCHES` (= 2), fire one signal anchored to the first matching event. Evidence carries the distinct families that fired, the total match count, and up to 3 example commands (truncated to 80 chars).

The patterns use negative-lookaheads to distinguish *acting on* state vs *inspecting* it — `git stash list` and `git stash show` don't fire (they're read-only checks of what's stashed); `git stash` (push to stash, the state-changing variant) does. Same for `git reflog show` vs `git reflog`.

### Curated families

| Family | Patterns |
|--------|----------|
| `git-recovery` | `git reflog`, `git fsck`, `git reset --hard`, `git filter-branch`, `git update-ref`, `git cherry-pick --abort` |
| `git-state` | `git stash` (excluding `list`/`show`) |
| `git-archaeology` | `git cat-file`, `git checkout-index` |
| `process-recovery` | `kill -9`, `pkill` |
| `dep-desperation` | `--force-reinstall`, `--legacy-peer-deps`, `rm -rf node_modules`, `rm -fr node_modules`, `rimraf` |
| `investigation` | `strace`, `dtruss`, `lsof` |

## Window

None — whole-session count. The signal asks "did the agent reach into the long tail" at session level, not "how clustered".

A future refinement: time-windowed firing so a `git reflog` early in the session doesn't combine with a separate `kill -9` later. v1 punts.

## Weight rationale

2 — same as S3, S6, and S19. Conservative. The signal is binary at session level (fires once with magnitude in the evidence, not multi-fire), so the per-fire weight has to carry the severity.

## v1 limitations and the path to v2

The hand-curated list is admittedly arbitrary. What this codebase considers "rare" depends on its baseline: `kill -9` and `rm -rf node_modules` are routine in some development contexts and recovery flailing in others.

**The principle the signal expresses** is "deviation from the agent's typical vocabulary." v2 should derive rarity from corpus statistics:

1. Compute the agent's Bash-command token distribution across all healthy sessions
2. Each rare-command match becomes "this command's frequency in the corpus is below threshold X"
3. The fixed list disappears; the detector becomes data-driven

This is gated on calibration task #30 — once we have enough sessions through the engine to compute a stable baseline, the upgrade is mechanical.

## False positives

- **The agent was *asked* to do recovery work** ("figure out why this commit broke X" → `git reflog` is expected output). v1 doesn't gate on the preceding user message; v2 should skip when the rare command was scoped by user task.
- **Routine dev work in this codebase**: `kill -9` to restart a stuck process, `rm -rf node_modules` to reset dependencies. Will fire alongside genuine struggle and only calibration will separate them.
- **Power users**: a heavy `lsof` user looks struggle-shaped to this detector even when behaving correctly.

## False negatives

- **The agent finds an unusual approach via a *common* command**: chaining `find -exec` to do destructive work doesn't fire; `find` isn't on the list.
- **Languages and ecosystems we didn't curate**: heavy Java or Rust work has its own recovery vocabulary we missed.
- **Single-occurrence stress signals**: one `git reset --hard` to undo a bad merge isn't flailing; below the threshold so doesn't fire. Correct.

## Evidence shape

```ts
{
  kind: 'rare-command'
  families: readonly string[]   // sorted unique family names that fired
  matches: number               // total command-line matches in the session
  examples: readonly string[]   // up to 3 sample commands, truncated to 80 chars
}
```

## References

- Curated list informed by brainstorm captured in conversation; generalized "vocabulary expansion under pressure" framing originated there
- Engine: `packages/core/src/struggle.ts` → `detectRareCommand`, `RARE_COMMAND_PATTERNS`
- Tests: `packages/dashboard/tests/struggle.test.ts` → `describe('… S20 rare-command')`
- Calibration follow-up: task #30
