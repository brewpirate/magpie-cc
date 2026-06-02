# Architecture Deepening — Junior-Friendly Walkthrough

This document explains seven places in the codebase where the architecture can be improved, written for someone who has been working in the repo for a few weeks but hasn't done large refactors yet. Each candidate explains the problem, shows the current code, sketches the change, and lists the tests that would prove it works.

You don't have to do any of this. The point of the document is to make the trade-offs clear so we can decide together.

**Revision note.** The first draft was reviewed by parallel subagents that audited test coverage, schema content, panel reuse, scope cost, and the validity of upstream claims. Several confidence numbers and test claims were revised. The summary table and confidence numbers below reflect the post-audit view. Per-section corrections are flagged inline.

---

## Vocabulary used in this document

Read this first — the rest of the doc uses these terms repeatedly.

**Module.** Anything with an interface and an implementation. A single function, a file full of functions, a React component, a package. The unit doesn't matter; the *separation between what callers see and what's inside* does.

**Interface.** Everything a caller has to know to use the module: function signature, the types of arguments and return values, error behavior, ordering rules ("call this before that"), invariants the caller must uphold. **Not** just the TypeScript type signature.

**Implementation.** The code inside the module. Hidden from callers if the interface is doing its job.

**Deep module.** A module with a small interface and a lot of behavior behind it. One function, complicated body, callers benefit. Example: TanStack Query's `useQuery({ queryKey, queryFn })`. The interface is tiny; the implementation handles caching, retries, refetch, suspense, devtools.

**Shallow module.** A module whose interface is almost as complex as its implementation. The caller has to know everything anyway, so the module is just an extra step. Example: a function `addOne(n) { return n + 1 }`. Calling `addOne(5)` is no better than writing `5 + 1`.

**Seam.** The place where an interface lives — a spot where you can swap one implementation for another without rewriting callers. Tests use seams to substitute fakes. Configuration uses seams to switch behavior.

**Deletion test.** A thought experiment to tell if a module is deep or shallow: imagine deleting the module entirely. Does the complexity vanish (the module was shallow — a pass-through), or does it reappear in N callers (the module was deep — it was earning its keep)?

**Locality.** The property that everything you need to know to change a feature lives in one place. Bugs concentrate where decisions concentrate.

---

## The Seven Candidates

Confidence is on a 0–1 scale; "hours" assumes a developer already familiar with the codebase.

| # | Name | Conf | Hours | When to do it |
|---|------|------|-------|---------------|
| 1 | Compaction detection seam | 0.9  | 1–2h  | First — small, finishes existing work |
| 2 | Self-contained session panels | **0.55** ↓ | 4–8h | **Reconsider shape** — see revision in section |
| 3 | `sync_sessions.ts` internal split | 0.7  | 2–3d  | Only if alternate ingest sources appear |
| 4 | `loadSessions` invariant | 0.8  | 1–2h  | Alongside next session-routes change |
| 5 | Diary + Triage schemas to `@magpie/core` | **0.9** ↑ | 1–2h | Quick win, second |
| 6 | `@magpie/storage` package split | 0.7  | 3–5h  | Last; verify need first |
| 7 | OTLP `ParsedLogBatch` aggregate | **0.4** ↓ | 2–3h | **Probably retire** — premise was partially wrong |

Arrows mark confidences revised after the audit. C2 dropped on real evidence about cache coordination and zero cross-route reuse; C7 dropped because part of the parse seam already exists; C5 rose because the schemas are byte-identical (clean move) and a second pair (Triage) was found in the same audit.

---

## Candidate 1 — Finish the compaction-detection seam

### What you'll find today

There is a file called `packages/dashboard/src/lib/session-heuristics.ts`. It exports **two constants** and nothing else:

```ts
export const COMPACTION_MIN_DROP_TOKENS = 50_000
export const COMPACTION_MIN_DROP_FRACTION = 0.4
```

The file's docstring says it exists so the brush markers, vertical timeline, context-window card, and diagnostics tile all "agree on what counts as a compaction." But the **actual algorithm** for detecting a compaction event isn't in this file. It lives in three different components:

**In `ContextWindowCard.tsx`**, the function `findAutocompactDrops`:

```ts
for (let i = 1; i < series.length; i++) {
  const prev = series[i - 1].total
  const curr = series[i].total
  const dropAmount = prev - curr
  if (
    dropAmount >= COMPACTION_MIN_DROP_TOKENS &&
    dropAmount >= prev * COMPACTION_MIN_DROP_FRACTION
  ) {
    drops.push({ peakBefore: prev })
  }
}
```

**In `SessionVerticalTimeline.tsx`** the same loop, but it produces a different shape — it pushes a timeline row with peak/drop labels.

**In `Timeline.tsx`** the same loop again — it pushes an SVG marker on the brush strip.

### Why this is a problem

Three copies of the same rule. If we ever change the threshold logic — say, different thresholds per model — three files drift. The constants file *advertises* a seam (its docstring says "changing the thresholds here adjusts every consumer in one step"), but the seam is half-built.

Apply the deletion test to `session-heuristics.ts` as it stands today: delete the file, the three callers hardcode `50_000` and `0.4`. Two lines of complexity spread. That's the smallest possible deepening loss. The file is shallow — it advertises depth it doesn't deliver.

### What we'd change

Move the algorithm into the heuristics file. Each caller adapts its data into a common input and maps the output to its UI shape.

Sketch — not implementation:

```ts
// packages/dashboard/src/lib/session-heuristics.ts

export interface CompactionPoint {
  readonly idx: number       // position in the series
  readonly total: number     // token count after this turn
  readonly tsMs?: number     // optional, used by callers that need time
  readonly eventIndex?: number
}

export interface CompactionEvent {
  readonly at: CompactionPoint        // the turn that dropped
  readonly peakBefore: number         // tokens before the drop
  readonly dropAmount: number
  readonly dropFraction: number       // 0..1
}

export function detectCompactionEvents(
  series: readonly CompactionPoint[],
): CompactionEvent[] {
  const events: CompactionEvent[] = []
  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1]
    const curr = series[i]
    const dropAmount = prev.total - curr.total
    if (
      dropAmount >= COMPACTION_MIN_DROP_TOKENS &&
      dropAmount >= prev.total * COMPACTION_MIN_DROP_FRACTION
    ) {
      events.push({
        at: curr,
        peakBefore: prev.total,
        dropAmount,
        dropFraction: dropAmount / prev.total,
      })
    }
  }
  return events
}
```

Each caller becomes:

```ts
// In SessionVerticalTimeline.tsx (after)
const compactions = detectCompactionEvents(
  usageTurns.map((turn, idx) => ({ idx, total: turn.total, tsMs: turn.tsMs, eventIndex: turn.eventIndex })),
)
for (const event of compactions) {
  items.push({
    key: `compaction-${event.at.eventIndex}`,
    tsMs: event.at.tsMs!,
    lane: 'compaction',
    title: 'Context compacted',
    detail: `dropped ${formatTokens(event.dropAmount)} · peak ${formatTokens(event.peakBefore)}`,
  })
}
```

The detection rule lives in one file. The rendering rule lives in each component. Those are two different concerns; today they're tangled.

### How tests get better

**[revised]** There are no tests for the detection rule today — not even one. The dashboard test directory is e2e + one `struggle.test.ts`. So the win isn't "tests get better," it's "tests become *possible to write* without rendering React." The seam unlocks tests that don't exist yet.

After the change, `detectCompactionEvents` is a **pure function**: input is an array, output is an array, no React, no DOM. Tests look like:

```ts
test('detects a real compaction', () => {
  const events = detectCompactionEvents([
    { idx: 0, total: 800_000 },
    { idx: 1, total: 200_000 },  // dropped 600K, > 40% drop → event
  ])
  expect(events).toHaveLength(1)
  expect(events[0].peakBefore).toBe(800_000)
})

test('ignores ordinary tool-result shrinkage', () => {
  const events = detectCompactionEvents([
    { idx: 0, total: 50_000 },
    { idx: 1, total: 40_000 },  // dropped 10K, below threshold
  ])
  expect(events).toHaveLength(0)
})
```

Fast, clear, easy to add new cases (back-to-back compactions, single-turn series, etc.).

### How to check you did it right

Deletion test on the *new* function: if you delete `detectCompactionEvents`, the math reappears in three places. That's a real seam. Compare to today, where deleting `session-heuristics.ts` only loses two constants — that's a fake seam.

Also: each of the three callers should shrink by ~10 lines. If they don't, you probably haven't moved enough.

### What could go wrong

The three call sites use slightly different input shapes today (one tracks `idx`, another `tsMs`, another `eventIndex`). The common `CompactionPoint` type with all three fields optional handles this, but if future callers need *more* fields (e.g., model ID for per-model thresholds), the input shape grows. That's fine — it's still one shape, in one file.

### Confidence: 0.9

---

## Candidate 2 — Each session-detail card owns its data

### What you'll find today

The route `packages/dashboard/src/routes/sessions/$id.tsx` is a single component. It calls `useSessionDetails(id)` once at the top, gets back an array of events plus session metadata, and then passes slices of that data into each panel:

```tsx
// In sessions/$id.tsx (today, simplified)
const { data } = useSessionDetails(id)

return (
  <>
    <ContextWindowCard events={data.events} peakUsedTokens={...} modelIds={...} />
    <TokenBreakdownCard events={data.events} />
    <SkillsCard events={data.events} markers={...} />
    <ToolsCard toolCalls={data.toolCalls} />
    <SessionVerticalTimeline events={data.events} agentLanes={...} skillMarkers={...} />
  </>
)
```

Every panel takes `events` (or a slice of them) as a prop. The panel never fetches anything; it just renders what it's handed.

### Why this is a problem

Look at a card like `SkillsCard`. To understand "what does the skills card depend on?" you have to:

1. Open `SkillsCard.tsx` to see its props.
2. Open `sessions/$id.tsx` to see where those props come from.
3. Trace `data.events` back through `useSessionDetails` to find the actual fetch.

Everything the card needs is split across three files. The card itself can't be moved to a different route or composed differently without untangling all this.

There's also a memory note from a previous session: *"future plan is user-toggleable cards, each owns its own fetch, preferences, layout slot."* Today's panels are pure presentation — the opposite of that. The intent is documented but not realized.

Deletion test on a panel today: delete `SkillsCard.tsx`, the data fetch survives in `useSessionDetails`, the props pipeline survives in the route. Only the renderer dies. That's a thin renderer — a *shallow* module.

### What we'd change

Each card takes a `sessionId` and fetches what it needs.

```tsx
// In sessions/$id.tsx (after)
return (
  <>
    <ContextWindowCard sessionId={id} />
    <TokenBreakdownCard sessionId={id} />
    <SkillsCard sessionId={id} />
    <ToolsCard sessionId={id} />
    <SessionVerticalTimeline sessionId={id} />
  </>
)
```

Inside each card:

```tsx
// SkillsCard.tsx (after, simplified)
export function SkillsCard({ sessionId }: { sessionId: string }) {
  const { data, isLoading } = useSessionSkillMarkers(sessionId)
  if (isLoading) return <Skeleton />
  return <div>{/* render */}</div>
}
```

The route becomes a layout component plus state about *which* cards are mounted (driven by user preferences later). Each card is now responsible for its own fetch, loading state, and derivation.

You won't have a performance problem from many `useQuery` calls. TanStack Query's cache deduplicates: ten cards asking for the same `['session', id, 'events']` key share one fetch.

### Splitting the fetch

Today there is *one* `useSessionDetails` that returns everything. We probably want to split it:

- `useSessionEvents(id)` — the raw event stream (heavy)
- `useSessionMeta(id)` — session metadata, peak tokens, model ids (cheap)
- `useSessionSkillMarkers(id)` — skills + commands (small derived list)
- `useSessionToolCalls(id)` — the tool_calls table for this session

Each card pulls only what it needs. `ContextWindowCard` doesn't need the full event array — just the growth series and model IDs. If the server doesn't have endpoints for these narrower slices yet, that's a separate question (you can keep using `useSessionDetails` inside each card initially and split server-side later).

### How tests get better

Today there are **zero component tests** for any of the 11 session panels — the dashboard is e2e-only. The refactor doesn't improve tests; it makes them *possible* without prop-fixture gymnastics. Same caveat as C1: the baseline is zero, and tests would have to be added.

### How to check you did it right

- The route file should shrink dramatically. Today around 500 lines; after, probably under 200.
- A new card can be added by writing one new file. No route changes required (other than importing it).
- If you wanted to show the same card on a different page (e.g. a comparison view), you could — it only needs `sessionId`.

### What could go wrong — [revised, this section now leads the candidate]

Audit surfaced four problems large enough to question whether this refactor should happen in the shape sketched above.

1. **Zero cross-route reuse today.** All 11 panels are imported only by `routes/sessions/$id.tsx`. They are always rendered together. The headline benefit of self-containment — "reuse a card elsewhere" — has no concrete use case waiting.

2. **Cache invalidation becomes a coordination problem.** Today the route's mutations (`useRenameSession`, `useAttachTag`, etc.) invalidate `['session', sessionId]` once. If 11 panels each own a `useQuery`, every mutation needs to invalidate all of their keys — either by convention, a shared invalidation hook, or a key factory. Whichever you pick is *a new pattern* the codebase doesn't have today.

3. **The prop-threading we'd delete is small.** Roughly 15–20 lines of prop forwarding plus ~8 lines of destructuring in the route. Real, but not large.

4. **Two competing fetch patterns would coexist.** The events sub-route (`$id_.events.tsx`) already streams via SSE — a different fetch shape. Adding per-panel `useQuery` ownership on `$id.tsx` creates a third pattern in the same feature.

**Alternative shape worth grilling**: thread the data through a shallower wrapper (`<SessionPanels data={data} />`) or a small React context inside the route. That removes the prop-forwarding boilerplate without taking on cache coordination or contradicting the codebase's existing fetch convention. Probably the right move; needs a separate grilling pass to confirm.

### Confidence: 0.55 [revised from 0.85]

Drop reflects the audit findings above. The original 0.85 was based on a plausible-sounding design intent that doesn't survive contact with the actual route's mutation flow. Recommend deferring this refactor in the proposed shape and re-grilling the wrapper/context alternative before committing.

---

## Candidate 3 — Split `sync_sessions.ts` into discovery, parse, persist

### What you'll find today

`packages/server/lib/sync_sessions.ts` is 570 lines. It does four things in one function:

1. Scans `~/.claude/projects/**/*.jsonl` to find session files.
2. Reads the JSONL files from disk, tracking byte offsets in the `jsonl_offsets` table so re-runs only read new content.
3. Parses each line, accumulating per-session totals and per-day token rollups.
4. Writes three tables (`sessions`, `token_usage`, `tool_calls`) inside one `execWrite` transaction.

Step 3 (parsing) has been pulled into a function called `accumulateLines` — that's good. But steps 1, 2, and 4 are still fused inside the main `syncSessions` function. The 50+ lines of UPSERT SQL for the persistence step are inline.

### Why this is a problem

If you want to write a test for "given this accumulator, are the UPSERTs correct?" you can't. The UPSERT code only runs as part of `syncSessions`, which requires real files on disk. So today's tests either set up a tmpdir with fake JSONL files (slow, brittle) or skip the persistence layer entirely.

If a future task is "read sessions from a different source — maybe a REPL or a replay tool," there's no entry point. You'd have to copy the persistence block, which is the whole problem we're trying to solve.

Deletion test today on `sync_sessions.ts` as a whole: deletion would scatter file I/O, parsing, and persistence code everywhere. So the module **is** earning its keep at the outer boundary. It's deep on the outside, monolithic on the inside.

### What we'd change

Pull three named functions out, leaving `syncSessions` as an orchestrator.

```ts
// 1. Discovery — what files do we need to read, from what offset?
interface SyncSourcePlan {
  files: ReadonlyArray<{ path: string; fromOffset: number; mtime: number }>
}
export function planSyncSources(opts: {
  db: Database
  rootDir?: string
}): SyncSourcePlan

// 2. Parse — pure. (This is essentially today's accumulateLines, made an
// exported entry point with a name that describes its role.)
export function accumulateSession(opts: {
  sessionId: string
  lines: readonly string[]
  acc?: SessionAccum
}): {
  acc: SessionAccum
  toolCalls: ToolCallRecord[]
  parseErrorCount: number
}

// 3. Persist — one execWrite, all three tables.
export function persistSessionRollup(opts: {
  db: Database
  acc: SessionAccum
  toolCalls: readonly ToolCallRecord[]
  syncedAt: string
}): void
```

`syncSessions` becomes a short loop:

```ts
export async function syncSessions(db: Database): Promise<SyncResult> {
  const plan = planSyncSources({ db })
  const result: SyncResult = { sessionsSynced: 0, /* … */ }
  for (const file of plan.files) {
    const lines = readNewLinesFrom(file)         // a small helper for I/O
    const { acc, toolCalls, parseErrorCount } = accumulateSession({
      sessionId: deriveSessionId(file),
      lines,
    })
    persistSessionRollup({ db, acc, toolCalls, syncedAt: new Date().toISOString() })
    // bookkeeping…
  }
  return result
}
```

Each phase is independently testable.

### How tests get better

**[revised]** `accumulateLines` already has a `describe('accumulateLines (pure)')` block in `packages/server/tests/sync_sessions.test.ts`. So the parse-layer test win is **already realized**. What this refactor *would* unlock:

- `persistSessionRollup`: in-memory database (`newMemoryDb()` is the existing test helper), feed a constructed accumulator, assert row counts and the `ended_at` write-forward rule. **This is the new test surface — today, the persistence block only runs via tmpdir integration tests.**
- `planSyncSources`: can be tested with a fake `rootDir` or by stubbing `db` calls.
- `syncSessions`: integration test stays.

### How to check you did it right

`syncSessions` itself should fit on one screen after the change (maybe 30-50 lines). If it's still 200+, the seams aren't doing their job.

The `execWrite` transaction must still span all three table writes. If you split persistence across multiple `execWrite` calls, you've broken atomicity — sync interrupted halfway would leave inconsistent data. The transaction boundary is the seam's responsibility.

### What could go wrong

- The `execWrite` boundary is load-bearing. The persistence function takes both `acc` and `toolCalls` so all three writes happen in one transaction — don't accidentally let callers persist them separately.
- This refactor pays back when a second ingest source appears. If that's not on the roadmap, this is preventive work — fine to defer.

### Confidence: 0.7 [revised from 0.75]

Drop reflects that the parse-layer test win is already in place; the remaining win is persistence-layer testing plus future ingest sources.

---

## Candidate 4 — Tag decoration becomes a fetch invariant, not a step you must remember

### What you'll find today

There's a helper called `attachTagsToSessions(db, rows)` in `packages/server/lib/queries/session-tags.ts`. It does one IN-list query for all sessions and returns the rows with a `tags: Tag[]` field added.

You'll find it called from at least three places:

```ts
// packages/server/lib/live_sessions.ts
const raw = db.prepare('SELECT … FROM sessions s …').all(/* … */)
return attachTagsToSessions(db, raw)

// packages/server/lib/queries/session-stats.ts — similar call

// Various route handlers — similar call
```

At the route boundary, the result is parsed with `SessionSchema.array().parse(rows)`. `SessionSchema` requires a `tags` field — not optional.

### Why this is a problem

If you write a new query that fetches sessions and forget to call `attachTagsToSessions`, your code compiles. It runs. Then at the route boundary, `SessionSchema.array().parse` fails because `tags` is `undefined`. You get a Zod parse error at runtime, not a type error at build time.

The decoration step is a **post-condition the caller must remember**. The compiler can't help you. The seam exists (the helper), but the discipline of using it is informal.

Deletion test on `attachTagsToSessions`: deleting it means inlining the tag-join query in three places. So it's earning its keep. But the way it's *invoked* is fragile.

### What we'd change

Wrap the fetch and the decoration into a single function. Callers can't get an untagged session out — the type system makes it impossible.

```ts
// packages/server/lib/sessions/load.ts (new)
export function loadLiveSessions(db: Database): LiveSession[] {
  const raw = db.prepare(/* the live-window SELECT */).all() as Array<{ session_id: string }>
  const decorated = attachTagsToSessions(db, raw)
  return LiveSessionSchema.array().parse(decorated)
}

export function loadSessionsByIds(db: Database, ids: readonly string[]): Session[] {
  const raw = db.prepare(/* SELECT … WHERE session_id IN (...) */).all(...) as Array<{ session_id: string }>
  const decorated = attachTagsToSessions(db, raw)
  return SessionSchema.array().parse(decorated)
}

export function loadSessionList(db: Database, opts: SessionListOpts): Session[] {
  /* same pattern */
}
```

`attachTagsToSessions` becomes a *private* helper used only by these `load*` functions. Routes and other lib code call `loadLiveSessions` / `loadSessionsByIds` / `loadSessionList`. There is no path to a `Session` object that bypasses tag decoration.

Three thin entry points (one per use case) instead of one mega-function with a `scope` union — easier to find the right one, easier to extend.

### What this actually fixes — [revised]

This is a **contract problem, not a test gap.** There are zero direct tests for `attachTagsToSessions` today, and that wouldn't change much after the refactor. What changes is the *shape of the failure mode*:

- Today: write a session-fetching route, forget the decoration, code compiles, runs, fails at the route boundary with a Zod parse error at runtime.
- After: forgetting the helper means you wrote raw SQL in a route — caught by code review or a lint pattern.

The win is correctness-by-construction. The tests you'd write are the same tests; the bugs you'd write are fewer.

### How to check you did it right

- Grep the codebase for `attachTagsToSessions`. After the refactor, it should appear in `lib/sessions/load.ts` and nowhere else.
- Grep for `SessionSchema.array().parse(`. Most or all call sites should now be inside `load*` functions, not in routes.

### What could go wrong

If a route only needs *some* session columns (a projection), the `load*` functions might over-fetch. If that becomes a problem, add `loadSessionSummaries` that returns a narrower schema. Don't add `select` arguments — that pushes the same forgettability problem one level down.

### Confidence: 0.8

---

## Candidate 5 — Move duplicated schemas to `@magpie/core`

### What you'll find today

The rule `.claude/rules/zod-schemas.md` says: *"Zod schemas are the single source of truth for data types. Never define TypeScript interfaces separately for data that crosses API or module boundaries."*

But the diary schemas are defined **twice**:

```ts
// packages/server/routes/diary.ts (line 224)
const DiaryBlockSchema = z.object({ /* … */ })

// packages/dashboard/src/lib/schemas.ts (lines 118 and 128)
export const DiarySessionLinkSchema = z.discriminatedUnion('tier', [/* … */])
export const DiaryBlockSchema = z.object({
  /* … */
  sessions: z.array(DiarySessionLinkSchema),
})
```

The dashboard's `lib/schemas.ts` already does the right thing for most schemas — it re-exports from `@magpie/core`:

```ts
// schemas.ts lines 1-33 — good pattern
import { SessionSchema } from '@magpie/core'
export {
  AttentionIssueSchema,
  TagSchema,
  // …many more — all from core
} from '@magpie/core'
```

But the diary schemas got added later and skipped this pattern. They're maintained in two places.

### Why this is a problem

If the server adds a field to `DiaryBlockSchema`, the dashboard's parse silently ignores it (Zod strips unknown fields by default). The dashboard's TypeScript types don't include the new field. Nobody notices until someone needs the field on the frontend and discovers the schemas have drifted.

Deletion test on the dashboard's copy: delete it, the dashboard's runtime parsing breaks immediately (import error). So the copy is doing work — but it's not adding *new* work. It's just a parallel definition. That's the shallow-duplication signal.

### What we'd change

Move the diary schemas to `packages/core/src/schemas/diary.ts`, re-export from `packages/core/src/index.ts`, and have both server and dashboard import from `@magpie/core`.

```ts
// packages/core/src/schemas/diary.ts (new)
import { z } from 'zod'
export const DiarySessionLinkSchema = z.discriminatedUnion('tier', [/* … */])
export type DiarySessionLink = z.infer<typeof DiarySessionLinkSchema>
export const DiaryBlockSchema = z.object({/* … */})
export type DiaryBlock = z.infer<typeof DiaryBlockSchema>
```

```ts
// packages/core/src/index.ts — add re-exports
export { DiarySessionLinkSchema, DiaryBlockSchema } from './schemas/diary'
export type { DiarySessionLink, DiaryBlock } from './schemas/diary'
```

Then delete the two duplicate definitions. Server's `routes/diary.ts` imports from `@magpie/core`. Dashboard's `lib/schemas.ts` removes its copy and re-exports from `@magpie/core` (matching the pattern used for `TagSchema`, `SessionSchema`, etc.).

While you're in `lib/schemas.ts`, audit for other duplicates. Anything defined in *both* server and dashboard should move to core.

### How tests get better

The TypeScript compiler now enforces consistency. If the server changes `DiaryBlockSchema`, the dashboard's type for `DiaryBlock` changes too — the dashboard either updates to use the new field or gets a compile error.

### How to check you did it right

- Grep `DiaryBlockSchema` — only one definition remains, in `packages/core/src/schemas/diary.ts`.
- Run `bun run check` — the build passes.
- Open the dashboard, check that the diary still renders correctly.

### What could go wrong — [revised]

Audit verdict: **no drift on diary schemas.** They are structurally identical between server and dashboard. The only differences are cosmetic (object spread vs `.extend()`). Moving them to core is a clean no-op for behavior. This was the main risk in the original draft and it has been retired.

**Scope expansion from the same audit:**

- **`TriageSessionSchema` and `TriageResponseSchema` are also duplicated, byte-identical** between server and dashboard. Move them at the same time as diary — same shape of work, no extra risk.
- **`ApiErrorRowSchema` has already drifted** — dashboard is stricter (rejects null `event_name`/`timestamp`) than server (which allows null). Do **not** unify this in the C5 refactor; it would be a breaking change either direction. Flag for a separate decision.
- **`ClaudeSettingsSchema` is fundamentally asymmetric** — server uses `z.record(z.string(), z.unknown())` (accepts anything), dashboard uses a 30-field strict schema for UI editing. They serve different purposes. Not a candidate for unification.

### Confidence: 0.9 [revised from 0.85]

Up because the audit verified no drift, found additional matching duplicates (Triage) at zero extra cost, and explicitly ruled out the two schemas that *would* have been dangerous to unify (ApiErrorRow, ClaudeSettings). The risk side of C5 collapsed.

---

## Candidate 6 — Split storage row schemas into `@magpie/storage`

### What you'll find today

`@magpie/core` exports both **API-shaped** schemas (`SessionSchema`, `TagSchema`, `LiveSessionSchema`) and **storage-row** schemas (`SessionRowSchema`, `OtelEventRowSchema`, `LiveSessionStateRowSchema`). They live side-by-side in `packages/core/src/index.ts`.

The dashboard imports from `@magpie/core`. Technically, nothing stops a dashboard component from doing:

```ts
import { SessionRowSchema } from '@magpie/core'  // works today
```

…even though the dashboard has no business knowing about storage rows. Those are server-internal — column nullability, SQLite type quirks, all the things a frontend should be insulated from.

### Why this is a problem

Storage row schemas describe how data looks coming out of `db.prepare(...).all()`. They encode SQLite column types — sometimes nullable strings that the API contract turns into non-nullable, sometimes JSON-encoded fields that the API parses. If the dashboard imports these, it ends up reasoning about storage details instead of the API contract.

Right now this is mostly theoretical — the dashboard probably doesn't import `*Row` types in production. But the *option* is open. The dependency graph allows the wrong thing.

### What we'd change

Move storage row schemas into a new package: `packages/storage/` exporting `@magpie/storage`. Add it as a dependency of `packages/server` only. The dashboard's `package.json` does not depend on it.

```
packages/
  core/          ← API contracts, logger, cron. Both server + dashboard.
  storage/       ← Row schemas, DDL constants. Server only.
  server/        ← depends on core + storage + zqlite
  dashboard/     ← depends on core only
  zqlite/        ← unchanged
```

Now `import { SessionRowSchema } from '@magpie/storage'` is a build error in dashboard — the package isn't reachable.

### How tests get better

This is mostly a structural improvement, not a test-quality win. The benefit is *preventing* a class of mistake (dashboard reaching into storage details), not testing for it.

### How to check you did it right

- Try `import { SessionRowSchema } from '@magpie/core'` in a dashboard file — should fail to typecheck.
- The server's imports for row schemas all point to `@magpie/storage`.

### What could go wrong

The new package adds toolchain weight: a `package.json`, a `tsconfig.json`, a build step. For a two-application monorepo, this might be over-engineering.

**Before doing this work, grep**: are there any dashboard files importing `*Row` schemas today? If not, this is preventive infrastructure. Worth doing only if the cost is low and the discipline matters to you.

### Confidence: 0.7

---

## Candidate 7 — OTLP `ParsedLogBatch` aggregate — [revised: largely retired]

### What the first draft claimed

That `insertLogBatch` interleaves Zod parsing, drop-reason classification, and database inserts in one opaque block, and that splitting parsing from insertion would unlock pure-function testing.

### What the audit actually found

Most of the parse seam **already exists**. `parseLogRecord` is a separate function at `packages/server/lib/otlp.ts` lines 270–340 — a pure per-record parser that returns either a `PreparedRow` or a `DropReason`. `insertLogBatch` (lines 199–260) is already organized as:

1. Validate the outer payload against the OTLP schema.
2. Open an `execWrite` transaction.
3. For each record: call `parseLogRecord`, then insert (or collect the drop reason).

This is closer to "orchestration that delegates to a pure parser" than to "parsing fused with insertion." The first draft overstated the problem.

### What's left

There is one smaller seam still missing: a `ParsedLogBatch` aggregate that holds the parsed records + drop reasons before any insertion. Today the drop reasons are collected inside the `execWrite` loop, so you can't observe "what would this payload parse into" without writing rows. Extracting that aggregate would enable batch-level parse tests without a db — but the win is small because `parseLogRecord` is already individually testable, and the OTLP test file (`tests/otlp_parse.test.ts`) already exercises real fixtures end-to-end.

### Recommendation

**Probably retire this candidate.** The premise was partially wrong, and the residual win (batch-level aggregate) doesn't justify touching a hot path. Only revisit if a concrete second consumer of parsed-but-not-persisted records appears (replay tooling, dead-letter queue, alternate sink).

### Confidence: 0.4 [revised from 0.6]

Drop reflects that the first draft's framing was off: the parse seam is mostly there, and the remaining gap is too small to motivate the work on its own.

---

## Cross-candidate patterns

Looking at the seven together, three patterns appear repeatedly:

**Pattern A — Half-extracted seams.** Someone created the file or wrote the memory note, but the leverage didn't follow. Constants were extracted but the algorithm wasn't (C1). The design intent was documented but the data flow wasn't reorganized (C2). Fixing these is the cheapest deepening work because the design choice is already made — you're finishing it, not designing it.

**Pattern B — Forgettable post-conditions.** A helper exists, and callers must remember to use it. Forgetting it produces a runtime error, not a compile error. The fix is to make the helper unavoidable: hide it inside a function that does *both* the fetch and the decoration, so callers can't get the wrong shape (C4).

**Pattern C — Parse/persist fusion.** Originally I claimed two ingest pipelines fit this pattern. The audit showed only C3 (sync sessions) genuinely does — C7 (OTLP) already has its parse seam at the per-record level. So the pattern applies, but to one site, not two. Worth keeping the framing for future ingest work.

When you recognize the pattern, the fix is mostly predetermined. **Verify the premise before recommending the fix** — the C7 mistake came from trusting an upstream agent's verdict without re-reading the file.

---

## Recommended order, if you do them — [revised]

| Order | Candidate | Hours | Why |
|-------|-----------|-------|-----|
| 1 | C1 — compaction seam | 1–2h | Smallest scope. Three callers, one new function. Finishes existing work on this branch. |
| 2 | C5 — diary + triage schemas to core | 1–2h | Audit verified no drift; clean move. Scope expanded to include `TriageSessionSchema`/`TriageResponseSchema`. |
| 3 | C4 — `loadSessions` invariant | 1–2h | Pays back across three call sites. Real runtime bug today (forgotten decoration → Zod parse error). Reframed as contract fix, not test fix. |
| — | **C2 — self-contained panels** | — | **Deferred. Re-grill the wrapper/context alternative first** — the proposed shape creates a cache-coordination problem with no concrete reuse case. |
| 4 | C3 — sync_sessions split | 2–3d | Only when a second ingest source is on the horizon. Big refactor for a future win. |
| 5 | C6 — `@magpie/storage` package | 3–5h | Grep first; if no dashboard files import `*Row` schemas today, this is preventive infra. |
| — | **C7 — OTLP aggregate** | — | **Retired** unless a second consumer of parsed-but-not-persisted records appears. Per-record parse seam already exists. |

Doing the top three (C1, C5, C4) is roughly half a day of work and covers the highest-confidence wins.

---

## Open questions — [revised]

1. **C2 alternative shape**: instead of self-contained panels, would a thin `<SessionPanels data={data} />` wrapper or a small React context inside the route remove the prop-threading without taking on cache coordination? Grill this before doing C2 in any shape.
2. **C4 `loadSessions`**: three thin entry points (`loadLiveSessions`, `loadSessionsByIds`, `loadSessionList`) or one with a discriminator union? *(Doc recommends three thin entry points — easier to find the right one.)*
3. **C5 / C6**: keep one `@magpie/core` and split *within* it via sub-path imports, or split into separate packages? *(Doc recommends separate packages for C6 — the dependency graph itself enforces the rule.)*
4. **C3**: is alternate-source ingest (REPL eval, replay tooling) actually on the roadmap? *(If no, defer.)*
5. **`ApiErrorRowSchema` drift** (surfaced by the C5 audit): dashboard is stricter than server. Pick a direction and unify, or document the asymmetry. Not part of any candidate above — flagged separately.

Pick a candidate (or multiple) and we can grill the specific interface choices in more depth before any code is written.
