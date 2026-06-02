#!/bin/bash
# SessionStart hook — prepares a freshly-cloned Claude Code on the web
# container so the project's gates AND in-browser (Playwright) validation
# work without manual setup.
#
# Why this exists: web sessions run in an ephemeral container with the repo
# cloned fresh and nothing installed. Tests/linters need `node_modules`, and
# visual validation of the dashboard needs a Playwright browser binary. This
# hook installs both at session start so the agent can verify behaviour, not
# just types.
set -euo pipefail

# Only run in the remote (Claude Code on the web) sandbox. A developer running
# Claude Code locally already has dependencies and their own Playwright cache;
# running this there would be redundant and could disturb that local cache.
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"

# 1. Install workspace dependencies. Plain `bun install` (not
#    `--frozen-lockfile`) so the post-install container snapshot is cached and
#    reused on later sessions. This step is fatal: the session is unusable for
#    any gate without node_modules.
echo "session-start: installing workspace dependencies (bun install)" >&2
bun install

# 2. Install the Chromium browser binary Playwright drives for in-browser
#    visual validation of the dashboard. The repo already ships
#    packages/dashboard/playwright.config.ts (chromium project), so only the
#    binary is missing in a fresh container.
#
#    Best-effort, NOT fatal: Playwright browser binaries download from
#    cdn.playwright.dev, which some environment network policies block (a 403
#    there leaves the install a silent no-op). If the binary is absent we log a
#    clear warning and continue — the non-visual gates (tsc / biome / bun test)
#    still work. To enable in-browser validation, allow cdn.playwright.dev in
#    the environment's network policy and start a new session.
echo "session-start: installing Playwright Chromium browser binary" >&2
bunx playwright install chromium >&2 || true

# Verify the binary actually landed rather than trusting the installer's exit
# code (it can exit 0 even when the CDN download was blocked).
if find "${HOME:-/root}/.cache/ms-playwright" -maxdepth 1 -type d -name 'chromium-*' 2>/dev/null | grep -q .; then
  echo "session-start: Playwright Chromium ready — in-browser validation available" >&2
else
  echo "session-start: WARNING — Chromium not installed (cdn.playwright.dev is likely blocked by the network policy). In-browser validation is unavailable until the policy allows it; non-visual gates still work." >&2
fi
