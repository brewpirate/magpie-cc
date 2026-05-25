# GritQL Plugin Roadmap — Encoding `.claude/rules/` as Gates

## Context

This is an **agent-driven** codebase (per the `feedback_agent_driven_project_design` memory). Rules in prose are read inconsistently; rules encoded as gates fire every time. The `naming.grit` plugin and the ratcheted-per-package `biome.json` `overrides` pattern (both committed) prove the model: **encode judgment mechanically, ratchet outward, diagnostic-as-spec**.

Goal: catalog which of the 16 rule files contain patterns that **can** become GritQL plugins, prioritize, and sketch each one to the level where another agent can pick one up and ship it. *First turn locks the pattern (loose, gating); second turn refines (allowlist, message tightening, scope expansion).*

This roadmap does **not** build plugins — it identifies which to build, in what order, with what shape. Each prioritized plugin becomes a tracked issue + a focused PR. Tracking issues:

- **Tier 1: #282** — high-value gates, clean AST fit (8 plugins)
- **Tier 2: #283** — design-needed (2 plugins: literal-union trap, JSON.parse cast)
- **Tier 3: #284** — heuristic / lower priority (3 plugins)

---

## Methodology — three classes per rule

For each rule in `.claude/rules/`, classify each enforcement bullet as:

- **Already gated** (`biome:*`, `tsc`, `knip`, existing scanner) — leave alone.
- **GritQL-able** (AST-detectable single-file structural pattern) — plugin candidate.
- **Genuinely review-only** (architectural judgment, semantic equivalence, cross-file reasoning beyond scanner reach) — stays in prose.

Plugin priority = (violation frequency) × (GritQL fit) × (gap value — does it close a known gap that ate session-time?).

---

## Inventory — all 16 rules

| Rule file | Already gated | GritQL plugin opportunity | True review-only |
|---|---|---|---|
| `the-craft.md` | — | — | Operating posture (whole rule) |
| `agent-discipline.md` | scanner:discipline (TODO/FIXME/HACK, `@ts-ignore`); scanner:duplication | — (existing scanners sufficient) | Gold plating, test weakening, STUCK judgment |
| `broken-windows.md` | (meta — gated via other rules) | — | "Is this a window worth fixing now" |
| `bun-native-apis.md` | — | **`node-fs-facade.grit`** (path-aware import gate) | — |
| `dependency-injection.md` | — | **`db-singleton-injection.grit`** (`getDb()` outside index.ts) | — |
| `dry-and-reuse.md` | scanner:duplication (KNOWN_PATTERNS) | **`literal-union-trap.grit`** (generic 3+ member literal-union detection) | Semantic duplication (different field names, same concept) |
| `error-handling.md` | biome:useThrowOnlyError, useThrowNewError; scanner:duplication (`errorMessage()`) | `broad-try-catch.grit` (entire-handler try-catch) — heuristic | Try-catch *scope* judgment, fire-and-forget shape |
| `hard-requirements.md` | tsc strict; biome:noConsole / ternaries; scanner:discipline; package.json | **`tsdoc-required.grit`** (exported decl missing `/** */`) | — |
| `imports-and-modules.md` | biome:noReExportAll; knip; tsc; scanner:discipline (`../` in dashboard) | `mock-module-path.grit` (test path-string match) — narrow | `node:` allowlist judgment, ordering |
| `naming-and-style.md` | biome:useNumericSeparators / ternaries / noConsole; `naming.grit` (live — abbreviations + single-char) | **`process-env-allowlist.grit`** (env access path gate); **`name-what-it-walks.grit`** (generic-name strictness ratchet on top of `naming.grit`); `thin-routes.grit` (handler statement count, heuristic) | Action+subject naming, "one operation per line" |
| `options-objects.md` | biome:useMaxParams ≤2 | — | Interface shape (flat vs nested), destructure location |
| `react-patterns.md` | biome:useSortedClasses; tsc; react-doctor | **`use-query-centralization.grit`** (hook factories outside `useQueries.ts`); **`arbitrary-tailwind.grit`** (`text-[…]` etc) | `cn()` usage, design-token judgment |
| `testing.md` | bun test; biome:noExcessiveNestedTestSuites | — (`newMemoryDb` use hard to express structurally) | Test naming, behavior-vs-implementation |
| `typescript-patterns.md` | tsc strict; biome:useExhaustiveSwitchCases / useExplicitType; scanner:discipline (`@ts-ignore`); scanner:duplication (`.all() as`) | **`json-parse-cast.grit`** (`JSON.parse(...) as <Type>`) | `??` over `\|\|`, `readonly` params, `as const` / `satisfies` judgment |
| `zod-schemas.md` | tsc; scanner:duplication (cast bans, timestamp form) | **`schema-first.grit`** (`interface` warning + `type` not derived from `z.infer` warning) | Parsing-at-boundary discipline, discriminated-union judgment |

---

## Prioritized roadmap

### Tier 1 — known gaps, clean GritQL fit, high value (issue #282)

Each: closes a documented gap, AST-clear pattern, file-path scoping via `biome.json` overrides, allowlist on first turn that tightens on second turn.

1. **`tsdoc-required.grit`** — `hard-requirements.md` gap (`useTsdoc` absent in Biome 2.4.14).
   - **Catches:** `export function`, `export class`, `export const`, `export type`, `export interface` (module top-level) **without** a preceding `/** … */` block.
   - **First turn:** flag exports without TSDoc. Allowlist: re-exports (`export { X } from …`), single-arrow consts where the type is inferred and obvious, `*.test.ts`.
   - **Second turn:** tighten allowlist; add suggested-fix message ("see hard-requirements.md TSDoc section").
   - **Scope ratchet:** start `packages/core/src/**` (smallest, cleanest), expand outward.

2. **`node-fs-facade.grit`** — `bun-native-apis.md` is currently *all* review-only. **Proves the path-aware allowlist pattern that later plugins reuse.**
   - **Catches:** `import { … } from 'node:fs'` / `'node:fs/promises'` anywhere except the facade itself + build scripts + tests.
   - **Allowlist (via `biome.json` `overrides`):** `packages/core/src/fs/**`, `packages/*/scripts/**`, `packages/*/tests/**`, `packages/dashboard/scripts/build*.ts`.
   - **First turn:** flag direct imports. **Second turn:** tighten if the allowlist proves overly permissive.

3. **`db-singleton-injection.grit`** — `dependency-injection.md` is review-only; the "never call `getDb()` in lib/route" pattern is currently invisible until a test fails.
   - **Catches:** `getDb()` calls outside `packages/server/index.ts` and `packages/server/db.ts`.
   - **Allowlist:** tests (`*.test.ts`), the entry/db files themselves.
   - **Bonus:** flags `import { getDb } from '../db'` in lib/route files too — even importing the singleton is the smell.

4. **`process-env-allowlist.grit`** — `naming-and-style.md` `process.env` rule is prose only; agents inline `process.env.FOO` in route handlers freely.
   - **Catches:** `process.env.X` reads outside the rule's allowed files (`packages/server/index.ts`, `packages/server/db.ts`, `packages/*/scripts/**`).
   - **Allowlist:** as named in the rule + tests + route handlers with intentional overrides (carve-out comment).
   - **Note:** complements but does NOT replace `biome:noProcessEnv` (which flags *all* `process.env`); this plugin is the path-aware version the rule actually wants.

5. **`use-query-centralization.grit`** — `react-patterns.md` review-only; the centralization in `useQueries.ts` is honored by convention and slips silently when not.
   - **Catches:** `useQuery(` / `useMutation(` / `useInfiniteQuery(` / `useQueries(` calls outside `packages/dashboard/src/hooks/useQueries.ts`.
   - **Allowlist:** the centralized file + tests.
   - **First turn loose:** allow `useMutation` inline (often local to a component). **Second turn:** flip and require centralization for all.

6. **`schema-first.grit`** — codifies `zod-schemas.md` "Schema-First Development" as a gate. *(Subsumes the narrower `interface-shadowing-schema.grit` that was originally in Tier 2.)*
   - **Two diagnostics:**
     - **(warning) `interface Foo {…}`** anywhere in non-exempt code — "Interfaces are not the source of truth; declare a Zod schema and infer the type (`type Foo = z.infer<typeof FooSchema>`). Rename to `*Opts` / `*Props` if this is a parameter bag or React-props bag."
     - **(warning, second-turn → error) `type X = …`** where the RHS does **not** contain `z.infer` and is not a sanctioned shape — "Type alias is not derived from a Zod schema. Use `z.infer<typeof Y>`, or the `as const` tuple pattern for literal unions, or a function signature for behavior contracts."
   - **Sanctioned (not violations):**
     - `type X = z.infer<typeof Schema>` and its extensions (`& {…}`, intersections, omits).
     - `type X = (typeof CONST_TUPLE)[number]` — the `as const` indexed-access pattern (e.g. range presets).
     - `type X = (…) => Y` — function-signature behavior contracts (Hono handler types, callbacks).
     - `type X = OtherType` — simple re-alias / re-export.
     - **`*Opts` interfaces** (parameter bags — explicitly exempted by `zod-schemas.md`).
     - **`*Props` interfaces** (React component props — idiomatic).
     - **`packages/zqlite/src/**`** — the Zod-introspection library itself (library internals).
     - **Test files** (`*.test.ts`, `**/tests/**`).
   - **First turn (lock):** both diagnostics at `warn`. Allowlist generous to absorb existing legitimate cases.
   - **Second turn (refine):** elevate the bare-`type` rule to `error` in `packages/core/src/**` (the most schema-rich tree); tighten the allowlist as audits pass.
   - **Scope ratchet:** start `packages/core/src/**`; expand to `packages/dashboard/src/lib/schemas.ts`; then dashboard panels; then server. **Expected initial fire-count is large** — the naming-and-style audit found 164 interfaces, ~105 outside `*Opts`/`*Props` exemptions. Plan a sweep PR alongside the first-turn landing, or land warning-only and triage.

7. **`arbitrary-tailwind.grit`** — codifies `react-patterns.md` "no arbitrary values" as a gate. *(Promoted from Tier 3 — design-token enforcement matters and the cost of inline `text-[#fff]` accumulating is the same vocabulary-drift problem as the range presets.)*
   - **Catches:** `className` string literals + `cn(…)` arguments containing arbitrary-value Tailwind syntax — regex shape `\b[a-z]+-\[[^\]]+\]` (matches `text-[#fff]`, `bg-[rgba(0,0,0,0.5)]`, `py-[3px]`, `w-[42rem]`, …).
   - **Locations:** JSX `className="…"` attribute string literals; arguments to `cn(…)`. Template literals (`` `text-[${color}]` ``) deferred to second turn — harder AST shape.
   - **Allowlist:** test directories. The rule is "use design tokens" and a complete palette ships (`bg-card`, `text-foreground`, `status-green/amber/red/cyan/orange`, `muted-foreground`, …).
   - **Diagnostic:** *"Tailwind arbitrary value `<MATCH>` — use a design token (`bg-card`, `text-foreground`, `status-*`, …) per react-patterns.md. If no token fits, the design system is incomplete — surface that, don't paper over with `[…]`."* Steer agents toward *extending the palette*, not exempting a site.
   - **First turn (lock):** warning, scoped to one or two cleanest panels. **Second turn:** error, expand scope per-directory ratchet.
   - **Scope ratchet:** dashboard only. Start `packages/dashboard/src/components/ui/**`; ratchet to `components/panels/**` then `routes/**`. **Expected initial fire-count:** unknown — pre-landing grep to size.

8. **`name-what-it-walks.grit`** — `naming-and-style.md` "Index and Counter Variables" review-only; the **second turn of `naming.grit`'s strictness ratchet**.
   - **Problem solved:** the existing `naming.grit` floor is "no single-char + no abbreviations." An agent fixing `for (const i of rows)` renames to `for (const index of rows)` — gate-safe but missing the *ceiling* (`rowIndex`). This plugin makes the gate's floor the rule's ceiling.
   - **Catches:** bare generic names as `JsIdentifierBinding` — `index`, `count`, `value`, `item`, `entry`, `result`, `data`, `obj`, `arr` — when used standalone (not as a suffix in a compound like `rowIndex`, `errorCount`, `userData`).
   - **Suggested-fix via AST context** (the load-bearing design choice): when the binding is the variable of `for (const NAME of COLLECTION)`, `.map((NAME) => …)`, `.filter((NAME) => …)`, etc., capture COLLECTION and produce a contextual diagnostic — e.g. *"`index` is too generic — name what it walks: `rowIndex`, `dayOffset`, `<collection>Index`."* Use GritQL's pattern variables to interpolate.
   - **Separate plugin from `naming.grit`** (not an extension). `naming.grit` catches abbreviations + single-chars; this catches generic-but-correct-cased names (the upgrade ladder). Separation lets each ratchet on its own per-package schedule via `biome.json` overrides.
   - **First turn (lock):** flag `index`, `count`, `value` standalone; allowlist test-fixture names, arrow-function single-arg parameters where AST context is genuinely ambiguous (`.then((value) => …)` on an untyped promise).
   - **Second turn (refine):** narrow the allowlist; possibly broaden the generic-name set (`thing`, `args`, `params` were excluded from `naming.grit` as ambiguous — re-examine here).
   - **Scope ratchet:** start `packages/core/` (smallest, already cleanest per the core audit); expand to `server`, then `dashboard`.
   - **Why Tier 1 not Tier 2/3:** directly closes the "agent fixes to the floor not the ceiling" failure mode; canonical example of *gates ratcheting in strictness, not just in scope*; the contextual-suggestion template will be reused by later plugins.

### Tier 2 — high value but design needed (issue #283)

1. **`literal-union-trap.grit`** — `dry-and-reuse.md` crown jewel. The trap detector for unknown duplication.
   - **Catches per-file:** `TsTypeAliasDeclaration` or `TsUnionType` containing 3+ `TsLiteralType` members (the structural shape `'a' | 'b' | 'c'`).
   - **Cross-file is the hard part.** GritQL is single-file. Two designs to evaluate:
     - **(a) Aggregator-after-scan:** GritQL flags ALL 3+-member literal unions as candidates with a stable identifier; a small Bun script (or extension to `detect-duplication.ts`) groups diagnostics by union-set membership, fails CI when the same set appears in ≥N files. Splits the work cleanly: GritQL finds candidates, the scanner does cross-file accounting.
     - **(b) Single-file flag only:** GritQL flags every 3+-member literal union with *"consider extracting to `packages/core/src/presets/`"* — noisy on first turn but useful as a write-time prompt (the agent has to confirm/dismiss when declaring one).
   - **Recommended:** start with (b) on first turn (lock the pattern of flagging), evolve to (a) on second turn (cross-file ratchet).
   - **Allowlist:** unions inside `packages/core/src/presets/**` (the destination); status enums whose set is genuinely local and not crossing the server↔dashboard boundary (carve-out comment).

2. **`json-parse-cast.grit`** — extends the SQL-row-cast pattern (#236 / #237) to JSON.
   - **Catches:** `JSON.parse(…) as <Type>` where `<Type>` is not `unknown` / `Record<string, unknown>`.
   - **Allowlist:** casts to `unknown` / `Record<string, unknown>` (explicitly OK per `zod-schemas.md` for nested JSONL parsing).
   - **First turn:** flag the cast. **Second turn:** suggested-fix in the diagnostic — `Schema.parse(JSON.parse(...))` form.

### Tier 3 — heuristic, ship after Tier 1+2 prove the model (issue #284)

1. **`thin-routes.grit`** — `naming-and-style.md` review-only; "business logic in routes" is the most common shape violation.
   - **Catches:** Hono route handler (`app.get(…, async (c) => {…})`) with body containing N+ statements OR a nested loop OR a multi-step aggregation. Heuristic threshold (start ~25 statements; tune from data).
   - **Allowlist:** `/** @thin-route-exempt — <reason> */` JSDoc carve-out for genuinely-small-but-long routes.
   - **Sequencing:** land after #271 cleanup so the gate doesn't fire on cleanup-in-progress.

2. **`broad-try-catch.grit`** — `error-handling.md` narrow-scope judgment.
   - **Catches:** function body that consists *entirely* of a single `try`/`catch` wrapping the whole logic.
   - **Allowlist:** background-loop handlers (`setInterval(async () => { try { … } catch { } })` — the codified pattern); routes are caught by `thin-routes.grit` separately.

3. **`mock-module-path.grit`** — `imports-and-modules.md` narrow rule.
   - **Catches:** `mock.module('X', …)` in a `*.test.ts` where `'X'` doesn't appear as an `import … from 'X'` in the file under test.
   - **Cross-file lookup needed** — may be better as a scanner pass than a GritQL plugin. Evaluate the implementation cost before committing.

### Skip — genuinely not GritQL territory

- **`the-craft.md`**, **`broken-windows.md`** — operating posture / meta. No plugin.
- **`options-objects.md`** — `biome:useMaxParams` already handles it.
- **`testing.md`** — `newMemoryDb()` adoption and behavior-vs-implementation are judgment calls.
- **Most architectural judgments** — interface shape, naming-action+subject, destructure location, `cn()` usage, design-token judgment, "schema-first" mid-migration grey zones.

---

## Critical files to be modified (per plugin)

The pattern is identical for every plugin in all three tiers:

- **New:** `.biome-plugins/<plugin-name>.grit` — use `naming.grit` as the template structure.
- **Modify:** `biome.json` — add to `plugins` array; add `overrides` for first-turn scoping.
- **Modify:** corresponding `.claude/rules/<rule>.md` — add `` `biome:<plugin-name>` `` to the `## Enforcement` bullets.
- **Optional:** test fixture under the plugin's intended scope confirming fires + doesn't false-positive on allowlisted file.

Concrete representative paths:

- `.biome-plugins/naming.grit` (existing template)
- `.biome-plugins/tsdoc-required.grit` (Tier 1 #1)
- `biome.json:124-126` (existing `plugins` block — extend; existing `overrides` array — add per-plugin scoping)
- `.claude/rules/hard-requirements.md` (add `biome:tsdoc-required` to the `## Enforcement` bullets)

---

## Cross-cutting design notes

- **GritQL vs scanner division of labor.** GritQL is AST, single-file, biome-integrated, runs in pre-commit + CI automatically. The scanner is regex, cross-file, runs in pre-commit + CI as a separate step. The right split:
  - **GritQL:** AST patterns inside code (imports, declarations, calls, casts, structural shapes). Tier 1 + most of Tier 2.
  - **Scanner (`detect-duplication.ts` / `detect-discipline.ts`):** patterns that span multiple files (the literal-union-trap aggregator); patterns in non-code files (markdown, configs); patterns regex catches where AST is overkill (the existing `KNOWN_PATTERNS`).
- **Ratcheted scope is non-negotiable.** Every new plugin lands with `biome.json` `overrides` that scope it tight (one package, sometimes one path). Widen after the first sweep is clean. This matches the proven `naming.grit` pattern.
- **Strictness ratchet — gates evolve in *floor*, not just scope.** A gate's first turn locks the most-egregious pattern (single-char vars, raw abbreviations); a *second* gate (or a refined version of the first) raises the floor closer to the rule's ceiling (generic names like `index`/`count`/`value` → context-specific `rowIndex`/`errorCount`/`firstEvent`). This prevents the "agent fixes to the floor, not the ceiling" failure mode. The `name-what-it-walks.grit` plugin (Tier 1 #8) is the canonical example. Plan for *two-stage gates* on any rule whose ceiling is too contextual for one pattern. Encode the second stage as a separate `.grit` file so each stage ratchets on its own per-package schedule.
- **Diagnostic-as-spec.** Each plugin's diagnostic message is what the agent sees. Treat it as part of the rule, not commentary. Pattern: `<concrete violation> → <suggested fix> (per <rule-file>)`.
- **Allowlist evolution.** First turn allowlists are generous (e.g., `useQuery` allowed in tests, in any `useX` hook). Second turn tightens. Encode allowlists in GritQL `not $name <: or { … }` blocks or via `biome.json` `overrides` includes — never inline magic comments unless the plugin defines a carve-out marker.
- **What this roadmap does NOT do.** It does not move the existing scanners' work to GritQL. Both layers coexist; the scanner ratchet (`KNOWN_PATTERNS` in `detect-duplication.ts`) keeps growing, GritQL plugins add a parallel layer for things AST-shaped enough.

---

## Verification (per plugin landed)

- Plugin file present at `.biome-plugins/<name>.grit`; `biome.json` registers it.
- `bun run lint` (or `biome lint`) — runs to completion with the plugin loaded, no engine errors.
- Fires on a deliberately-bad test fixture under the plugin's scope; does **not** fire on an allowlisted fixture.
- Per-package scope (initial ratchet position) holds — `biome.json` `overrides` confines the plugin to the intended package(s).
- Pre-commit + CI runs cleanly post-sweep; the new diagnostic only appears on intentional violations.
- The corresponding rule file's `## Enforcement` block updated to cite the new `biome:<plugin-name>` annotation.

End-to-end: `bun run check` clean, `bun run lint` clean, `bun test` green, pre-commit clean, CI green.

---

## Suggested order of execution

Sequenced by value-per-effort, dependencies, and learning value (each later plugin gets the model of the earlier ones):

1. **`tsdoc-required.grit`** — smallest pattern, closes a clean gap, good first-turn template.
2. **`node-fs-facade.grit`** — proves path-aware allowlist via `biome.json` overrides.
3. **`db-singleton-injection.grit`** — same shape as #2; locks the architectural seam.
4. **`process-env-allowlist.grit`** — same shape; closes a pervasive shape violation.
5. **`use-query-centralization.grit`** — first frontend plugin.
6. **`arbitrary-tailwind.grit`** — parallel-trackable (dashboard ratchet); doesn't conflict with prior plugins.
7. **`name-what-it-walks.grit`** — second-turn-of-naming-gate; schedule after the current `naming.grit` sweep finishes (don't pile both ratchets onto agents at once — let the floor solidify before raising it).
8. **`schema-first.grit`** — largest blast radius in Tier 1; needs templates proven first + a co-required sweep PR.
9. **`json-parse-cast.grit`** — Tier 2; extends an existing scanner pattern, low risk.
10. **`literal-union-trap.grit`** — Tier 2 crown jewel; after the contextual-suggestion template from #7 is proven.
11. The remainder of Tier 3 (`broad-try-catch.grit`, `thin-routes.grit`, `mock-module-path.grit`) as value/time allows.

Each plugin = its own focused PR. First-turn lands loose (allowlist generous, ratchet position narrow). Sweep clean. Tighten in a follow-up PR.

---

## Out of scope (don't silently expand)

- Building any plugin in this roadmap — this is the plan; the tracking issues (#282 / #283 / #284) gate the work, and each plugin is its own PR.
- Replacing existing scanners with GritQL versions — coexistence is the design.
- Cross-language GritQL ambition (CSS class-name detection in Tailwind class strings is on the edge of what's supportable; if `arbitrary-tailwind.grit` proves hard, defer the template-literal case to a second turn or scanner sibling).
- Restructuring `biome.json` beyond the additive `plugins` entries and `overrides` scoping.

---

## Related

- `feedback_agent_driven_project_design` memory — the design bias that motivates this.
- `project_naming_gate` memory — the proven template (`naming.grit` + `biome.json` overrides ratchet).
- `dry-and-reuse.md` — the canonical rule the `literal-union-trap.grit` (Tier 2 #1) directly serves.
- #203 — `useNamingConvention` rollout (parallel track; the per-rule path-scoping work is the same flavor).
- #237 / #238 — scanner ratchet precedents (`KNOWN_PATTERNS` additions); GritQL is the AST-level sibling layer.
- `.biome-plugins/naming.grit` + `biome.json:124-126` — the proven scaffold every new plugin clones from.
