---
name: pr-workflow
description: >
  Take action on PR review feedback async without blindly implementing every
  nit. Defines the autonomy boundary (mechanical vs surface-to-user), the
  monitor pattern, and the reply convention.

  Invoke when:
    - User asks to "monitor for reviews and take action" or similar
    - You just opened a PR and review feedback is incoming
    - Review comments / CI failures are landing on a PR you own
    - User invokes explicitly via `/pr-workflow`

  Do NOT use when:
    - Creating the PR itself
    - Reviewing someone else's PR (use `zenflow:review`)
user-invocable: true
---

# PR Workflow

## Classify every comment before touching code

Four buckets. Walk them in order; first match wins.

### Mechanical → take action immediately

All four must hold:
1. Fix is local — one file, often one line
2. Fix is obvious from the comment
3. Cited rule exists and clearly applies
4. Fix doesn't change behaviour beyond what the comment specifies

Examples: lint violation with suggested fix, magic number → named constant,
missing `useMemo` on unstable ref, typo, dead comment.

### Judgment → surface to user, do not act

- Suggests a different approach with no clear right answer
- Scope expansion to other files / surfaces
- Tradeoff the original plan didn't anticipate

### Disagreement → surface to user, do not act

- Reviewer's claim is wrong (rule misapplied, false positive, missing context)
- Two review comments contradict each other
- Reviewer asks for something that violates a project rule

**Never silently capitulate. Never argue with the reviewer (especially a bot).
Surface to user.**

### Nit → ack required, action optional

Anything in the reviewer's `### Nits` section (info-severity naming-gate
advisories like `index → rowIndex`, `count → errorCount`).

- These are advisory, not blocking. The PR will not be `request-changes`-ed
  on nits alone.
- **Every nit MUST be acknowledged before requesting merge.** No silent
  skipping — that's how drift sneaks in.
- Ack is one of:
  - **Act:** make the rename, commit, then reply to the nit (or to the
    Nits section comment) with `Fixed in <sha> — <name> → <new-name>.`
  - **Decline:** reply with `Won't take action — <one-line reason>.` Valid
    reasons: scope ("out of scope for this PR — tracked in #N"),
    contract ("this is a wire-format field name, can't rename here"),
    readability ("renamed `index` → `i_*` would shadow the loop counter",
    etc.). "I disagree" alone is not a valid reason — escalate to
    DISAGREEMENT instead.
- Do NOT bundle nit acks into a single "fixed all nits" reply. Each nit
  gets its own line/reply so a future reader can see which were acted
  on and which were declined.
- If you have more than ~5 nits to decline for the same reason, write
  one reply listing all of them with the shared reason, then per-nit
  short references back to that reply.

---

## Monitor pattern

Persistent Monitor task. Each new event → one chat notification.

```
Monitor(
  persistent: true,
  command: ".claude/skills/pr-workflow/scripts/monitor-pr.sh <owner/repo> <pr-number> [branch]"
)
```

Stop with `TaskStop` on merge or when user steps away.

Event types:
- `REVIEW: <id>|<state>|<author>|<timestamp>|<excerpt>` — submission (APPROVED, CHANGES_REQUESTED, COMMENTED)
- `INLINE: <id>|<author>|<file:line>|<excerpt>` — line-by-line comment
- `COMMENT: <id>|<author>|<excerpt>` — PR-level comment
- `CHECK: <name>|<conclusion>` — CI transition

Your own replies echo back as `COMMENTED` reviews authored by you. Ignore.

---

## Take-action loop

Per `CHANGES_REQUESTED` (or substantive `COMMENTED`):

1. **Fetch** — review body + all inline comments:
   ```
   gh api repos/<repo>/pulls/<n>/reviews/<id> --jq .body
   gh api repos/<repo>/pulls/<n>/comments \
     --jq '.[] | "[\(.path):\(.line // .original_line)] \(.body)"'
   ```

2. **Triage** — write the classification out before touching code:
   ```
   - magic number line 647 → MECHANICAL
   - useMemo line 182 → MECHANICAL
   - extract live section as component line 318 → JUDGMENT (scope)
   - delete tone fallback line 40 → DISAGREEMENT (rule misapplied)
   - Nits section: 3 items → NIT (ack each before merge)
   ```

3. **Take action** on all MECHANICAL items in one commit. Commit message names them.

4. **Reply** to each addressed inline comment with the commit SHA:
   ```
   mcp__github-*__add_reply_to_pull_request_comment
     commentId=<id>
     body="Fixed in <sha> — <one-line change summary>."
   ```

5. **Surface** JUDGMENT + DISAGREEMENT in one message. Structure:
   ```
   Two comments need your call before I take action:

   1. [judgment] Line 318: <restate>. <your read>. <recommendation>?
   2. [disagreement] Line 40: <restate>. <why reviewer is wrong>. Push back?
   ```
   Wait for user response before acting.

6. **Ack every NIT.** For each item in the `### Nits` section: either
   commit the rename (then reply `Fixed in <sha> — …`) or post
   `Won't take action — <reason>.` No nit may be left silently
   un-acknowledged when you request merge. See the NIT bucket above
   for the valid-decline-reasons list.

7. **Push.** Bot re-reviews automatically. Loop.

---

## STUCK

Stop and surface to user when:
- Same review feedback fires twice after different fixes
- A MECHANICAL classification produced a wrong fix
- CI failures the diff doesn't explain
- Reviewer requests scope the PR can't absorb
- Two reviewers disagree

**Don't push code you don't believe in to make a review go away.**

---

## Worktree isolation (optional)

For long takedowns where the user keeps working on `main`:

```
EnterWorktree(name: "pr-<n>-revise")
```

Exit with `ExitWorktree` when done.

---

## Tools

| Need | Tool |
|---|---|
| Event stream | `Monitor` persistent=true |
| Stop stream | `TaskStop` |
| Fetch review | `gh api` or `mcp__github-*__pull_request_read` |
| Reply inline | `mcp__github-*__add_reply_to_pull_request_comment` |
| Isolation | `EnterWorktree` / `ExitWorktree` |
