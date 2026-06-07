# Card input standardization — one uniform `PageInputs`

## The problem

`PageContext` is the contract a library card reads its inputs from (range,
window, cwd, account, sessionId, projectHash, drilldown setter) instead of
taking bespoke props from the page that placed it (#338, the card-library
conversion). It was built incrementally — Slice 1 carried only `range`, then the
`/tokens` conversion added `window`/`cwd`/`account`/`onSelectCwd`, then the
entity-page conversions added `sessionId`/`projectHash`, then a separate
`projectRange`.

Because each addition was a separate agent session that saw only its own slice,
the shape accreted three avoidable problems:

1. **Field accretion with mixed presence semantics.** Every added field was
   `optional` (`undefined` when a page didn't supply it). A card reading `cwd`
   had to guess whether absent meant "no filter" or "this page never sets it",
   and presence checks were a grab-bag of `x !== undefined`, `x ?? ''`,
   `Boolean(x)`.

2. **A fake placeholder `range`.** `range` was typed `StandardRange` (the preset
   set *excluding* `'all'`). But the project-detail page's real range can be
   `'all'`. So `/projects/$hash` passed a fake `range="7d"` purely to satisfy
   the required type, and put its real range in a *parallel* field.

3. **A parallel `projectRange` field.** Added (typed `RangePreset`, allowing
   `'all'`) specifically because `range` couldn't hold `'all'`. A guard comment
   on `range` told project cards "do NOT read this — use `useProjectCardScope`".
   Two fields meaning "the active range", read through two different hooks.

## The decision — one uniform, complete `PageInputs`

There is now **one** card-input contract: `PageInputs` in
`src/components/pages/PageContext.tsx`. Two changes collapse the accretion:

- **`range` is the ONE range, typed `RangePreset`** (so `'all'` is allowed).
  `projectRange` is deleted; the project page passes its real range through
  `range`. The fake `range="7d"` placeholders on the project and session pages
  are dropped — the provider defaults `range` to `'7d'` when a page omits it.

- **Every field is always present (`null`/default when absent), never
  `undefined`.** `window`/`cwd`/`account`/`sessionId`/`projectHash` are
  `T | null`; `onSelectCwd` defaults to a no-op. `PageProvider` accepts a
  `Partial<PageInputs>` (a page passes only what it has) and layers it over a
  complete default, so `usePageContext()` always returns a complete shape.

**This is THE card-input contract.** Future cards/pages extend `PageInputs` —
they do not invent another parallel field. When adding a field: make it
definite-nullable with a `null` default, so the "always-present,
`null`-when-absent" invariant holds.

## The `toStandardRange` narrowing seam

`range` can now be `'all'`, but two downstream seams can't express it:

- `TokensQuery` / `WindowQuery` Zod enums in `@magpie/core` deliberately
  exclude `'all'` (a token window query needs a bounded span).
- `RANGE_DAYS` is `Record<StandardRange, number>` — `'all'` has no fixed day
  count.

`toStandardRange(range)` (in `src/lib/schemas.ts`) is the single narrowing seam:
it maps `'all'` to `'30d'` (the widest bounded window) and is the identity for
every other preset. At runtime the global pages never set `'all'`, so this only
fires as a type-safe floor (e.g. a token card placed on an `'all'`-range page).
Applied at exactly the five points that feed `range` into a `TokensQuery` or
`RANGE_DAYS`:

1. `useTokensQuery.ts` — the non-window `{ range }` branch.
2. `cards/tokens/TokensTimelineCard.tsx` — builds `{ range }` for `TokensQuery`.
3. `cards/tools/ToolLatencyCard.tsx` — `useToolLatency({ range })` (a
   `TokensQuery`).
4. `cards/metrics/EditAcceptanceCard.tsx` — `RANGE_DAYS[range]`.
5. `cards/metrics/ProductivityCard.tsx` — `RANGE_DAYS[range]`.

`RANGE_DAYS` stays keyed by `StandardRange` — that's correct, `'all'` has no day
count. The other ~11 range-reading cards pass `range` to api functions typed
`range: string`, so they need no narrowing (`RangePreset` is assignable to
`string`). `PressurePanel` widened its body `Range` alias to `RangePreset` too
(its only consumer, `useCompactionCliff`, takes `range: string`).

## The `undefined` → `null` migration (the runtime-only gotcha)

`tsc` does not catch this: a field that was `undefined`-when-absent is now
`null`-when-absent, so an `x !== undefined` presence check silently passes for
`null` (`null !== undefined` is `true`). Every presence check on a context
field was flipped to `!= null` / `!== null`:

- `useTokensQuery.ts` — `window`/`cwd`/`account` checks.
- `TokensByProject.tsx` — `activeCwd != null` (and its body prop typed
  `string | null`).
- `activity/SessionsTable.tsx`, `activity/UnifiedFailures.tsx` — `account_id`
  guards (these would otherwise have assigned `null` into a `string`-typed param
  — `tsc` *did* catch those two because the target type was non-nullable).

Truthy checks (`if (cwd)`, `Boolean(onSelectCwd)`) and `?? ''` floors work the
same for `null`, so they were left unchanged.
