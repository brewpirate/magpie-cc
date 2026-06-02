#!/usr/bin/env bash
# Stream PR review / comment / CI events as one stdout line per change.
# Designed for use with Claude Code's Monitor tool (persistent: true).
#
# Usage:
#   scripts/monitor-pr.sh <owner/repo> <pr-number> [branch-name]
#
# Example:
#   scripts/monitor-pr.sh brewpirate/magpie 135 feat/triage-redesign
#
# Stop via TaskStop with the monitor's task ID.

set -u

REPO="${1:?repo required (owner/repo)}"
PR="${2:?PR number required}"
BRANCH="${3:-}"

prev_reviews=""
prev_inline=""
prev_comments=""
prev_checks=""

while true; do
  # ── REVIEW submissions (APPROVED / CHANGES_REQUESTED / COMMENTED) ──────
  cur=$(gh api "repos/${REPO}/pulls/${PR}/reviews" \
    --jq '.[] | "\(.id)|\(.state)|\(.user.login)|\(.submitted_at)|\(.body // "" | gsub("\n"; " ") | .[0:200])"' \
    2>/dev/null || true)
  new=$(comm -13 <(echo "$prev_reviews" | sort) <(echo "$cur" | sort))
  [ -n "$new" ] && echo "REVIEW: $new"
  prev_reviews="$cur"

  # ── INLINE review comments (line-by-line) ─────────────────────────────
  # Note: replies you post echo back here as new comments by your own user.
  cur=$(gh api "repos/${REPO}/pulls/${PR}/comments" \
    --jq '.[] | "\(.id)|\(.user.login)|\(.path):\(.line // .original_line)|\(.body | gsub("\n"; " ") | .[0:200])"' \
    2>/dev/null || true)
  new=$(comm -13 <(echo "$prev_inline" | sort) <(echo "$cur" | sort))
  [ -n "$new" ] && echo "INLINE: $new"
  prev_inline="$cur"

  # ── PR-level issue comments ───────────────────────────────────────────
  cur=$(gh api "repos/${REPO}/issues/${PR}/comments" \
    --jq '.[] | "\(.id)|\(.user.login)|\(.body | gsub("\n"; " ") | .[0:200])"' \
    2>/dev/null || true)
  new=$(comm -13 <(echo "$prev_comments" | sort) <(echo "$cur" | sort))
  [ -n "$new" ] && echo "COMMENT: $new"
  prev_comments="$cur"

  # ── Completed CI check transitions ────────────────────────────────────
  if [ -n "$BRANCH" ]; then
    cur=$(gh api "repos/${REPO}/commits/${BRANCH}/check-runs" \
      --jq '.check_runs[] | select(.status == "completed") | "\(.name)|\(.conclusion)"' \
      2>/dev/null || true)
    new=$(comm -13 <(echo "$prev_checks" | sort) <(echo "$cur" | sort))
    [ -n "$new" ] && echo "CHECK: $new"
    prev_checks="$cur"
  fi

  sleep 60
done
