# Resume — SessionStatsBar tracking issue work

Saved 2026-05-18 ~10:05 before a Claude restart to refresh MCP server processes.

## State on disk

- **Tracking template** (new, first test drive): `.github/ISSUE_TEMPLATE/tracking.md` — uncommitted.
- **Issue body draft**: `docs/plans/session-stats-bar-tracking.md` — final form, ready to file as-is.
- **MCP auth fix**:
  - `~/.mcp.json` updated to invoke wrapper scripts (was: `gh mcp` with broken `GH_CONFIG_DIR` env).
  - `~/.local/bin/gh-mcp-brewpirate` and `~/.local/bin/gh-mcp-vx-daniel` — wrapper scripts that resolve per-user token from gh keyring at launch and exec gh mcp with `GH_TOKEN`. Smoke-tested working when invoked directly.
- **Memory notes added/updated**:
  - `feedback_scope_creep_through_discovery` — stop and use tracking-issue / spike workflow when investigation surfaces multiple distinct problems
  - `feedback_gh_use_brewpirate_mcp` (renamed `gh-mcp-brewpirate-tilde-trap`) — tilde-trap diagnosis + wrapper fix
- **Playwright session left open** with claude alive in `~/work/viaanix/repo/chirpstack-decoders` under UUID `63656521-620c-4984-a341-0abb83ea6797` — fine to close or leave running, not load-bearing.

## What to do next (in order)

1. **Verify the wrapper worked.** Call `mcp__github-brewpirate__get_me` — expect `"login":"brewpirate"`. If still `vx-daniel`, the wrapper isn't being invoked; check `ps -ef | grep gh-mcp` and confirm a wrapper process appears, and `~/.mcp.json` still has the wrapper paths.

2. **File the tracking issue.** Use `mcp__github-brewpirate__issue_write` with:
   - `method`: `"create"`
   - `owner`: `"brewpirate"`, `repo`: `"helios"`
   - `title`: `SessionStatsBar: stuck on "starting…" then jumps to "ended" while live`
   - `labels`: `["tracking"]` (label may not exist yet; if 422, retry without the label or create it first via a one-off API call)
   - `body`: contents of `docs/plans/session-stats-bar-tracking.md` (strip the leading HTML comment if desired)

   Save the returned issue number.

3. **Launch S1 and S2 spikes in parallel** as Explore subagents. Briefs are in the tracking issue body (Research spikes table). Each should report findings as text suitable for appending under its section.

4. **After both spikes report**: edit the issue (`mcp__github-brewpirate__issue_write` method `"update"`) to fill in spike findings, mark resolved hypotheses, and draft the Phases table. Then file each phase as a sub-issue, linking back to the tracking issue.

## Open decisions deferred

- Commit `.github/ISSUE_TEMPLATE/tracking.md` (and likely this resume file + the draft) to a branch or main? Currently uncommitted.
- Should the `tracking` label be created at the repo level? If yes, doing so eventually makes the template's auto-label work via GH UI.

## Recent investigation findings (already in issue draft, not repeating)

Bug 1 (stuck "starting…"), Bug 2 (false "ended"), Branch A falsified, three hypotheses with confidence + falsification. All in `docs/plans/session-stats-bar-tracking.md`.
