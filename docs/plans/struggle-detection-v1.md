# Struggle Detection v1 — MVP

## Scope

Three signals, one card, one session page. No `/triage` page, no live loop, no Telegram, no new endpoint. Reuses the 5000-event payload `/sessions/$id` already fetches.

Reference: GitHub issue #18 (full 19-signal proposal). This plan ships the smallest slice that proves the engine is worth the rest.

## Signals shipped

| ID | Name | Detection | Source field | Confidence |
|----|------|-----------|--------------|-----------|
| S1 | Duplicate tool calls | Same `(tool_name, hash(input))` ≥ 2× in a 5-turn rolling window | `message.content[].type=tool_use` with `.name` + `.input` | 0.9 — input is in JSONL; need to confirm passthrough preserves it |
| S2 | Tool errors | `tool_result` block with `is_error=true`, count > 1 per session | `message.content[].type=tool_result` with `.is_error` | 0.95 — Timeline already reads `is_error` (see `eventHasError`) |
| S5 | Output-token collapse | `output_tokens` < 50 for 3+ consecutive assistant turns | `message.usage.output_tokens` | 0.95 — field is in `SessionEventSchema` |

S1 is the riskiest of the three because input parsing hasn't been done before in the dashboard. Verification step (below) gates the rest.

**S2 is a downgrade from the issue's S2 ("interrupted bash" via `toolUseResult.interrupted`).** That field is a Claude Code wrapper that may not be surfaced through the dashboard's event payload. The downgrade is intentional: `is_error` is reliably present and the existing `eventHasError` walks the same path. Note in the card that S2 is "tool errors" not "interrupted bash" — separate counts on `is_error` and `interrupted` can be split later if/when we extend the schema.

## File map

```
packages/dashboard/src/lib/
  struggle.ts                    NEW — pure extractors + composite score
  struggle.test.ts               NEW — synthetic event streams, one test per signal + composite

packages/dashboard/src/components/panels/sessions/
  StruggleCard.tsx               NEW — renders score, three signal counts, evidence list

packages/dashboard/src/routes/sessions/
  $id.tsx                        EDIT — wire StruggleCard alongside existing cards
```

No server work. No schema migration. No new query hooks. Everything computes client-side from `data.events`.

## Engine API

```ts
// packages/dashboard/src/lib/struggle.ts

export type StruggleSignalKind = 'duplicate-tool' | 'tool-error' | 'output-collapse'

export interface StruggleSignalEvent {
  kind: StruggleSignalKind
  /** Source event uuid the signal fired on (or first uuid for a span like S5). */
  uuid: string | null
  /** Discriminated by `kind` — UI uses this for the evidence row text. */
  evidence:
    | { kind: 'duplicate-tool'; toolName: string; inputHash: string; calls: number }
    | { kind: 'tool-error'; toolUseId: string | null; snippet: string }
    | { kind: 'output-collapse'; consecutiveTurns: number; lastOutputTokens: number }
}

export interface StruggleScore {
  total: number
  byKind: Record<StruggleSignalKind, number>
  events: StruggleSignalEvent[]
}

export function computeStruggleScore(
  events: readonly SessionEvent[],
): StruggleScore
```

Single entry point. Pure function. No I/O. Memoizable on `events` reference (which `$id.tsx` already keeps stable across renders).

### Weights (v1, all guesses — document as such)

- S1: 3 per duplicate set fired (not per call — one entry per `(tool, input)` group with ≥2 calls)
- S2: 1 per error
- S5: 2 per collapse span (not per turn)

No threshold gate in v1 — card always renders. Color the score green/amber/red at < 3, 3-7, ≥ 8 so the eye picks out problem sessions without us needing to pick a "stuck or not" cutoff before we have data.

### Windowing

- **S1**: rolling 5-turn window. Walk events; for each tool_use, hash `(name, JSON.stringify(input))`, push into a map keyed by hash with value = list of turn indexes. Fire when a hash accumulates ≥ 2 entries within window. Don't double-count: once a hash has fired, suppress until it leaves the window and re-enters.
- **S2**: whole-session count.
- **S5**: contiguous-span scan over assistant turns with `usage.output_tokens` present.

### `hash(input)` choice

`Bun.hash(JSON.stringify(input))` if available browser-side; otherwise `JSON.stringify(input)` directly as the map key (memory cost is fine for ≤ 5000 events). Picking the simpler option until profiling says otherwise.

## Card UX

`StruggleCard` slots into the same 4-up row as `SkillsCard` / `ToolsCard` / `TasksCard`. Mirrors their structure (Card + CardHeader + body) — see `naming-and-style.md` exemptions for sibling-component conventions.

Layout (~280 px wide):

```
┌─ Struggle indicators ──────────────────┐
│ Score  7   ████░░░  amber              │
│                                         │
│ ⚠ 4   Duplicate Bash × 4               │
│ ✕ 3   Tool errors                       │
│ ↓ 1   Output-token collapse (3 turns)  │
│                                         │
│ ↳ top evidence:                         │
│   Bash "npm test" × 3                   │
│   Read "/tmp/file.txt" × 2              │
└────────────────────────────────────────┘
```

Empty state: "No signals." in muted text. Score 0 shows the same.

No interaction in v1. No clicking through to events. That's a follow-up if the surface earns it.

## Verification step before writing the extractors

**Mandatory.** Open one real session in dev mode, log `data.events.find(e => e.message?.role === 'assistant')?.message?.content` to the console, and confirm:

1. A `tool_use` block has a non-empty `.input` object (S1 viability).
2. A `tool_result` block (on a `user` role event) carries `.is_error` (S2 viability).
3. At least one assistant event has `message.usage.output_tokens` (S5 viability — already confirmed via schema, but verify it's actually populated).

If S1 fails: drop S1 from this PR, ship S2 + S5 only, file follow-up to surface tool inputs through the server. Don't widen scope to fix it inline.

If S2 fails: would be surprising given `Timeline.tsx:156-169` already reads `is_error` successfully. If it does fail, that's a bigger bug than this PR.

## Test plan (`bun test`)

`struggle.test.ts` — synthetic `SessionEvent[]` arrays, one describe block per signal:

- **S1**: feed three identical `Bash` tool_use events → expect score includes `duplicate-tool × 1` (one group of 3), not × 3. Negative: three different inputs → expect 0.
- **S2**: feed a tool_result with `is_error=true` × 4 → expect `tool-error × 4`, score = 4. Negative: no errors → 0.
- **S5**: feed 5 assistant turns with `output_tokens=[400, 30, 30, 30, 400]` → expect one collapse span of 3 turns. Negative: `[400, 30, 400]` → expect 0 (only 1 low turn).
- **Composite**: combine all three, hand-compute the score, assert exact equality. Locks the formula in tests so weight changes are deliberate.

No browser tests, no integration tests against a real session. The card is pure data → text; if the engine is right, the card is right.

## Verification at finish (the-craft "seen it run")

1. `bun test packages/dashboard/src/lib/struggle.test.ts` — green.
2. `bun run check` — clean.
3. Start dev (`bun run dev`), open one known-busy session in browser, screenshot the card. Confirm:
   - Score is a non-zero number.
   - At least one signal row appears.
   - Evidence list is readable, not a JSON blob.
4. Open a known-quiet session — confirm score 0 + "No signals" empty state.

## Risks / open questions

1. **S1 input access** — gated by verification step above. Confidence 0.7 it'll work; if it doesn't, plan downsizes to two signals.
2. **Hash stability** — `JSON.stringify` on an object with non-deterministic key order would double-count. Confidence 0.9 inputs come from Claude API with deterministic key order, but worth a one-line stable-stringify if we see false negatives.
3. **5-turn window definition** — "turn" here means assistant event with at least one tool_use, not raw event index. Walking by assistant turn keeps the window meaningful across long tool_result chains.
4. **Card placement** — slotting into the existing 4-up row may push another card to a new row depending on viewport. Will visually verify in step 3 of the run check; if it bumps layout poorly, defer to a 2-row arrangement (out of scope to redesign the row this PR).

## What's NOT in v1

- `/triage` page
- Real-time scoring loop
- Telegram alerts
- AttentionBar integration
- Cross-link from session header
- Cooldown / suppress / threshold env vars
- S3, S4, S6–S19
- Server-side scoring
- `struggle_alerts` table or any persistence
- Correlation endpoint

The whole point of v1 is to *use* the card for a week and decide whether the engine surfaces real problems before building any of the above.

## Estimated effort

- Engine + tests: half day
- Card + integration: 2 hours
- Verification + polish: 2 hours

One PR. Reviewer cost low — pure additive + one route edit.
