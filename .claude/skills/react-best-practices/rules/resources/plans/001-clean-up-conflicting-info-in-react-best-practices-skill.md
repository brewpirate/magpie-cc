# Clean Up Conflicting Info in react-best-practices Skill

## Context
The skill has multiple categories of conflicting/inconsistent information: stale counts, phantom tooling references, an experimental React API presented as stable, and inconsistent React Compiler guidance across memo-related rules.

## Conflicts Found

### A. Rule count mismatch
- **SKILL.md** says "58 rules" (correct)
- **metadata.json** abstract says "40+ rules" (stale)
- **AGENTS.md** abstract says "40+ rules" (stale)
- Actual rule files in `rules/`: **58**

### B. README references non-existent tooling
- References `src/` directory, `pnpm install/build/validate/extract-tests`, `test-cases.json`
- None of these exist — leftover from upstream Vercel repo's build system

### C. `<Activity>` presented as stable React API
- **`rendering-activity.md`** imports `{ Activity } from 'react'` as if it's a stable API
- `<Activity>` (formerly `<Offscreen>`) is **experimental/canary only** in React 19 — not in the stable release
- This will cause runtime errors if someone follows the rule

### D. Inconsistent React Compiler guidance across memo rules
- **`rerender-memo.md`** includes a note: "If your project has React Compiler enabled, manual memoization with `memo()` and `useMemo()` is not necessary"
- **`rerender-memo-with-default-value.md`**, **`rerender-functional-setstate.md`**, **`rerender-lazy-state-init.md`**, **`rerender-derived-state.md`** — all recommend `useMemo`/`memo` patterns but **none mention React Compiler**
- Should either: add the same caveat to all memo-related rules, or add it once in `_sections.md` for Section 5

### E. `server-cache-lru.md` uses `any` type
- Code example: `new LRUCache<string, any>` — violates the project's "no `any`" rule
- Should be `unknown` or a generic type parameter

### F. Package references (noted, not necessarily conflicts)
- `next/dynamic` in bundle-dynamic-imports.md, bundle-defer-third-party.md — Next.js-specific, but skill is explicitly "React and Next.js"
- `swr` in client-swr-dedup.md — barf uses TanStack Query, but again the skill is general
- `better-all` in async-dependencies.md — niche package, but rule provides vanilla alternative
- These are fine as-is since the skill describes itself as "React and Next.js"

## Changes

### 1. Fix rule count in `metadata.json`
- **File**: `.claude/skills/react-best-practices/metadata.json`
- Change "40+ rules" → "58 rules" in abstract

### 2. Fix rule count in `AGENTS.md`
- **File**: `.claude/skills/react-best-practices/AGENTS.md`
- Change "40+ rules" → "58 rules" in abstract

### 3. Simplify `README.md`
- **File**: `.claude/skills/react-best-practices/README.md`
- Remove references to `src/`, `pnpm` commands, `test-cases.json`, contributing workflow
- Keep as brief skill structure overview

### 4. Fix `rendering-activity.md` — mark `<Activity>` as experimental
- **File**: `.claude/skills/react-best-practices/rules/rendering-activity.md`
- Add clear note that `<Activity>` is experimental/canary-only, not in stable React 19
- Suggest conditional rendering or CSS `display:none` as stable alternatives

### 5. Add React Compiler caveat to all memo-related rules
- **Files**: `rules/rerender-memo-with-default-value.md`, `rules/rerender-functional-setstate.md`, `rules/rerender-lazy-state-init.md`, `rules/rerender-derived-state.md`, `rules/rerender-simple-expression-in-memo.md`
- Add the same note from `rerender-memo.md`: "If React Compiler is enabled, manual memoization is not necessary"

### 6. Fix `any` type in `server-cache-lru.md`
- **File**: `.claude/skills/react-best-practices/rules/server-cache-lru.md`
- Change `LRUCache<string, any>` → `LRUCache<string, unknown>`

## Verification
- `grep -r "40+" .claude/skills/react-best-practices/` — no stale counts
- `grep -r "pnpm\|src/" .claude/skills/react-best-practices/README.md` — no phantom tooling
- `grep -r ": any" .claude/skills/react-best-practices/rules/` — no `any` types
- Verify `rendering-activity.md` has experimental warning
- Verify React Compiler note exists in all 6 memo-related rule files
