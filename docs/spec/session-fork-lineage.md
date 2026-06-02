# SPEC: Session Fork Lineage

**Status:** Draft
**Issue:** [#175](https://github.com/brewpirate/magpie/issues/175)
**Related:** [#176](https://github.com/brewpirate/magpie/issues/176) (within-session lifecycle markers)
**Authority:** [Claude Code — Manage sessions](https://code.claude.com/docs/en/sessions)

## Goal

Persist Claude Code's session fork lineage (`forkedFrom`) into the command-center store and surface it in the dashboard so a user can see whether a session is a **root**, a **branch**, or neither — and jump between them.

## Non-goals

- Tracking `/resume` continuations as lineage. They reopen the same JSONL with the same `sessionId` and append events; there is no new row to relate. Within-row lifecycle counters are issue #176.
- Honouring `CLAUDE_CONFIG_DIR`. Current sync reads `~/.claude/projects/` directly; that's a separate path-config issue.
- Importing forks created in the desktop app, claude.ai/code, or the VS Code extension. Per the official docs, each maintains its own session history.

## Background — receipts

Claude Code creates a fork via three entry points:

- `/branch [name]` — slash command inside an active session
- `/rewind` — checkpoint-based rewind, also forks
- `claude --continue --fork-session` / `claude --resume <id> --fork-session` — CLI

All three write a new JSONL whose top-level fields include a `forkedFrom` object on every line that was **copied from the root session at branch time**. New-to-branch lines do not carry the field.

Verified empirically against `/home/daniel/.claude/projects/-home-daniel-work-viaanix-repo-chirpstack-decoders/9f04bff4-2a04-4ddc-bb5d-57623d978440.jsonl`:

| Property               | Value                                               |
| :--------------------- | :-------------------------------------------------- |
| Total lines            | 4,681                                               |
| Lines with `forkedFrom`| 504 (copied prefix)                                 |
| Lines without          | 4,177 (new-to-branch)                               |
| `forkedFrom` shape     | `{ sessionId: string, messageUuid: string }`        |
| First-line value       | `{ sessionId: "710ce6b4…", messageUuid: "cdb301ac…" }` |
| Branch's first `parentUuid` | `cdb301ac…` — resolves as a `uuid` inside the root file |

The branch-point message uuid (`forkedFrom.messageUuid` on the **last** copied line) equals the branch's first `parentUuid` — i.e., the conversation cleanly threads from the root into the branch with no synthetic boundary.

### Type discrepancy

`packages/server/lib/session_reader.ts:36` declares `forkedFrom?: string | null`. Real shape is the object above. The field is dormant — declared but never read elsewhere — so the wrong type has never bitten in practice. Fixing it before anyone builds on it is a precondition for this work, not a separate change.

### What `--resume` does NOT do

Verified against the resumed session `b797a021-c3e9-4b3e-a69b-d61a1c8dec3a.jsonl` in this project:

- Same `sessionId` as before the resume; same file extended with new events.
- No `forkedFrom`, `resumedFrom`, `originalSessionId`, `rootSessionId`, or `sourceSessionId` keys.
- Zero `uuid` overlap with any other session file (0 of 56 candidates).
- The presence of resume is detectable only via a `SessionStart:resume` hook-event line inside the same file — a within-row marker, not lineage.

This is why the feature scope cleanly splits at the row boundary: fork lineage here, lifecycle counters in #176.

## Data model

### `sessions` columns (new)

```sql
ALTER TABLE sessions ADD COLUMN forked_from_session_id TEXT;
ALTER TABLE sessions ADD COLUMN forked_from_message_uuid TEXT;
CREATE INDEX IF NOT EXISTS idx_sessions_forked_from
  ON sessions(forked_from_session_id);
```

Both nullable: NULL means "not a fork." We do not denormalise a `has_branches` column — derive it via a LEFT JOIN at query time. A root that loses its only branch (30-day cleanup) silently stops being labelled "Root" with no extra write.

### Migrations

Migrations follow the existing pattern in `packages/server/db.ts` — idempotent `CREATE TABLE` / `ALTER TABLE … ADD COLUMN` statements applied at startup. The two `ADD COLUMN`s and the `CREATE INDEX IF NOT EXISTS` slot in next to the existing session migrations. No data migration is needed; the next sync populates the new columns from the JSONLs.

### Typing fix

```ts
// packages/server/lib/session_reader.ts:36 — before
forkedFrom?: string | null

// after
forkedFrom?: {
  sessionId: string
  messageUuid: string
} | null
```

A matching Zod schema in `@magpie/core` (`ForkedFromSchema`) is added so the sync code parses-not-casts when reading the JSONL line:

```ts
const ForkedFromSchema = z
  .object({ sessionId: z.string(), messageUuid: z.string() })
  .nullable()
  .optional()
```

## Sync

Single change in `packages/server/lib/sync_sessions.ts`: when ingesting a JSONL, read line 0 only (the existing flow already touches it for other metadata). Parse via `ForkedFromSchema`. If non-null, set `forked_from_session_id` and `forked_from_message_uuid` on upsert; otherwise leave unset (i.e., explicit NULL on first insert, preserved on re-sync).

Cost: one extra JSON.parse per file at sync time; the read was already happening. No full-file scan.

Backfill: happens naturally — the existing sync re-touches every file, the new columns populate. No separate migration script.

### Edge cases

- **Root no longer on disk** (30-day cleanup): `forked_from_session_id` may point to a row that doesn't exist. The API surfaces the bare id; the UI degrades to non-linked text.
- **Multi-level branches** (a branch is itself forked): supported natively — each row points to its immediate parent. The UI shows one hop; full chains are a follow-up if it proves useful.
- **`forkedFrom` only on the copied prefix**: irrelevant — we read line 0 (always a copied line for a fork), which always carries it.

## API

### `@magpie/core` schemas

```ts
export const SessionForkInfoSchema = z.object({
  session_id: z.string(),
  message_uuid: z.string(),
})

export const SessionBranchSchema = z.object({
  session_id: z.string(),
  started_at: z.string(),
  message_uuid: z.string(),
})
```

### Session detail (`GET /sessions/:id`)

Extend the response schema:

```ts
forked_from: SessionForkInfoSchema.nullable(),
branches: z.array(SessionBranchSchema),
```

`forked_from` is the single immediate-parent pointer (or NULL). `branches` is the list of sessions pointing back to this one — derived via:

```sql
SELECT session_id, started_at, forked_from_message_uuid AS message_uuid
FROM sessions
WHERE forked_from_session_id = ?
ORDER BY started_at ASC
```

### Sessions list (`GET /sessions`)

Add a derived boolean:

```ts
has_branches: z.boolean(),
forked_from_session_id: z.string().nullable(),
```

Computed via a single LEFT JOIN aliased subquery (`EXISTS (SELECT 1 FROM sessions b WHERE b.forked_from_session_id = sessions.session_id)`). The raw `forked_from_session_id` is also exposed so the list-row badge can distinguish Branch vs Root without an extra request.

## Dashboard

### Session detail page

A new **Lineage** card on the session detail page, placed beneath the existing session header. Two states:

1. **Branched-from** (`forked_from` is set):

   > Branched from **[<root name or id>](…)** at message **<short uuid>**.

   The root id links to `/sessions/<id>`. If the root row is missing (cleanup), render as plain text without the link and append "(no longer available)".

2. **Has branches** (`branches.length > 0`):

   > **Branches off this session** (N)
   >
   > - <branch name or id> — branched at <short uuid> — <started_at relative>
   > - …

Both states can be present simultaneously (a branch can itself have branches). Renders both sections in order.

### Copy-fork button

Inline button in the session detail header, next to the existing session-id chip:

- Label: "Copy fork command"
- On click, copies `claude --resume <session-id> --fork-session` to clipboard and triggers the existing toast confirmation ("Copied to clipboard").
- Uses the same Button primitive and icon convention as other header actions (see `components/ui/Button.tsx` and the existing copy-id button).

### Sessions list badge

A small inline badge next to the session name on each row in the sessions list:

- `forked_from_session_id` is set → **"Branch"** badge (uses `muted` token).
- `has_branches` is true → **"Root"** badge (uses `accent` token).
- Neither → no badge.

Tooltip on hover: "Forked from <short id>" / "N branch(es)". Single small chip — no list expansion in the list view; that's the detail page's job.

## Acceptance criteria

Mirrors the issue. Repeated here so this doc is the canonical reference.

- [ ] `sessions` table has `forked_from_session_id` and `forked_from_message_uuid` columns and the documented index.
- [ ] `sync_sessions` reads line 0 of each JSONL via `ForkedFromSchema` and populates both columns; existing rows backfill on next sync without manual intervention.
- [ ] `session_reader.ts:36` matches the real shape; no `as` casts at the read sites.
- [ ] Session detail API returns `forked_from` and `branches`. Sessions list API returns `forked_from_session_id` and `has_branches`.
- [ ] Session detail page renders Lineage card with the two states, degrading gracefully when the root is missing.
- [ ] Copy-fork button copies `claude --resume <session-id> --fork-session` and shows the standard toast.
- [ ] Sessions list row shows a "Branch" or "Root" badge keyed off the new fields, with a tooltip.
- [ ] `bun run check`, `bun run lint`, `bun test` clean.
- [ ] At least one root + branch pair exists in the dev DB after sync (verified against the chirpstack-decoders project's known fork pair).

## Verification plan

1. **Sync correctness**: after sync, query `SELECT session_id, forked_from_session_id FROM sessions WHERE forked_from_session_id IS NOT NULL` and assert the chirpstack-decoders `9f04bff4…` row points at `710ce6b4…`.
2. **API shape**: `GET /sessions/9f04bff4…` returns `forked_from.session_id === "710ce6b4…"` and `forked_from.message_uuid === "cdb301ac…"` (the actual last-copied-line uuid). `GET /sessions/710ce6b4…` returns `branches` including `9f04bff4…`.
3. **UI smoke** (manual): open the branched session in the dashboard; confirm the Lineage card, the back-link to the root, and the badge in the sessions list. Click the Copy-fork button; paste in a terminal and confirm the command parses (`claude --resume <id> --fork-session --help` style dry-check is enough).
4. **Missing-root degradation**: temporarily rename the root JSONL out of the path, re-sync, refresh the branch detail page; confirm the "(no longer available)" fallback renders.

## Open questions

- Should the sessions-list badge be visible by default, or behind a settings toggle? Default visible for the first cut; revisit if it proves noisy.
- The "Root" badge appears only after a branch is created. Some users may prefer a persistent "fork-capable" affordance. Out of scope for v1.
