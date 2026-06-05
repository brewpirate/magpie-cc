---
paths:
  - "packages/dashboard/src/**/*.{ts,tsx}"
trigger_phrase:
  haiku: "react tanstack query tailwind patterns"
  opus: "react tanstack router query component conventions"
  sonnet: "react tanstack tailwind component conventions"
---

# React Patterns

## Enforcement

- `biome:useSortedClasses` — Tailwind class ordering, auto-fixed
- `biome:plugin .biome-plugins/use-query-centralization.grit` — flags `useQuery` / `useInfiniteQuery` / `useQueries` outside `packages/dashboard/src/hooks/useQueries.ts` and the `use-query-factory.ts` helper. First turn (current): `useMutation` is **not** flagged — inline mutations are common across panels and need a triage pass before the gate folds them in. Second turn (#282 item 5 ratchet): flip on `useMutation` too.
- `tsc` — TanStack Router auto-generated `routeTree.gen.ts` typings, component prop types
- `scanner:react-doctor` — `bun scripts/detect-react-doctor.ts` (`bun run react-doctor`), run via the `scripts/scan.ts` harness in pre-commit **and** CI. A deterministic frontend-quality score (0–100) over `packages/dashboard/src/**/*.tsx`, gating at a **≥ 97 floor**. Four weighted signals — arbitrary Tailwind values (0.40), static inline styles (0.25), boolean-prop proliferation ≥4 (0.20), oversized components >450 lines (0.15) — each a sub-score of `100·(1 − violations / denominator)`; the composite is their weighted sum. Landed at **97.2** after the migration that converted 242 → 2 arbitrary Tailwind values (the 2 left are Radix-provided dynamic CSS vars on the `Select` trigger, which have no static/token form). **Margin is thin on purpose-deferred work:** the size signal sits at 86 (21 dashboard files exceed 450 lines, none split yet), so the composite is only ~0.2 above the floor — splitting the largest routes (`cc-settings.tsx` at 3421 lines first) is the follow-up that buys real headroom. Previously this bullet named a "react-doctor" CI gate that had no implementation; it is now real.
- review-only — `useMutation` centralisation (until the second-turn ratchet), `mergeClassNames()` helper usage, `@/` alias preference (design-token usage / no-arbitrary-Tailwind-values is now gated by `scanner:react-doctor` above, not review-only)

## Stack

React 19 + TanStack Router v1 + TanStack Query v5 + Tailwind v4 + Recharts. No Zustand, no DaisyUI, no CodeMirror, no MUI.

## State Management

No global state library. State lives in:
- **TanStack Query** — all server state, auto-polling, cache invalidation
- **React `useState` / `useReducer`** — local component state
- **URL params / route params** — navigation state (TanStack Router)

## Data Fetching

All query hooks live in `packages/dashboard/src/hooks/useQueries.ts`. Every hook wraps `useQuery` with a `refetchInterval` or `staleTime` appropriate to data volatility:

```typescript
// Hook pattern — centralise query keys and fetch functions
export const useLiveSessions = () =>
  useQuery({
    queryKey: ['liveSessions'],
    queryFn: api.liveSessions,
    refetchInterval: 5_000,
  })
```

API functions live in `packages/dashboard/src/lib/api.ts`. Types come from `packages/dashboard/src/lib/schemas.ts` (Zod-inferred — see `zod-schemas.md`).

## Component Organisation

```
packages/dashboard/src/
  components/
    layout/       AppShell, Nav, CommandPalette, SettingsDrawer
    panels/       Feature panels (ActivityPage, TokensPage, SkillsPage, …)
    panels/tokens/ Token-specific sub-panels
    ui/           Primitive components: Badge, Button, Card, Sheet, Skeleton, Tile, Tooltip
    field-notes/  QuickCaptureModal
  hooks/          useQueries.ts — all TanStack Query hooks
  lib/
    api.ts        fetch wrappers keyed to the Hono server
    schemas.ts    Zod schemas and inferred types
    cron.ts       cron expression utilities
    platform.ts   OS / environment detection
  routes/         TanStack Router file-based routes
```

Primitive UI components (`ui/`) accept `className` and spread `HTMLAttributes` for composability. They use the `mergeClassNames()` helper from `ui/utils.ts`.

## Tailwind Custom Tokens

Use the project's custom design tokens — do not use arbitrary values:

| Token | Usage |
|-------|-------|
| `background`, `card`, `popover` | Background layers |
| `foreground`, `muted-foreground` | Text hierarchy |
| `border` | Borders |
| `primary`, `secondary`, `accent` | Brand / interactive colors |
| `muted` | Subtle backgrounds |
| `destructive` | Destructive actions |
| `status-*` (9 colors) | Status indicators — used **by meaning**, see the semantic contract below |

```tsx
// WRONG — arbitrary values or old token names
<span className="text-[#8888a0] bg-[#12121a]">
<span className="text-text-dim bg-surface">

// CORRECT — shadcn design tokens
<span className="text-muted-foreground bg-card">
```

### Status-color semantic contract

Enforcement: review-only. The companion comment lives next to the tokens in
`packages/dashboard/src/css/app.css`; this section is the authoritative rule.

The nine `status-*` colors carry **meaning**, not decoration. Use them by what
they mean, not by which hue looks nice in a given spot:

| Token | Role | Means |
|---|---|---|
| `status-green` | **semantic** | success / healthy / OK / completed |
| `status-amber` | **semantic** | warning / degraded / rate-limited |
| `status-red` | **semantic** | error / failure / critical (distinct from `destructive`, the *action* color for destructive buttons) |
| `status-orange` | severity accent | abnormal-but-not-error: truncated / interrupted / timed-out (between amber and red) |
| `status-cyan` | info accent | informational / active / neutral-highlight (no good-bad valence) |
| `status-purple` / `status-pink` / `status-lime` / `status-blue` | **categorical** | nominal series / tag / label colors only — NO fixed meaning; assign by a stable index, never to imply a state |

Rules:

- **Never** use the semantic trio (`green` / `amber` / `red`) decoratively — a
  red dot must mean something is wrong, not "this label needed a fourth color".
- For multi-series / nominal **chart** color (donut slices, treemap cells,
  non-valenced bars) use the **`--chart-1..5` categorical ramp**, not the
  `status-*` tokens. Cycle by stable index (`--chart-${n}`).
- **Outcome / health charts are the exception** — they intentionally use the
  semantic trio (`green=ok`, `red=errored`) because the state *is* the data.
- New nominal categories reach for `status-purple/pink/lime/blue` (or the
  chart ramp), never for `green/amber/red`.

## TanStack Router

Routes are file-based in `packages/dashboard/src/routes/`. Route tree is auto-generated by `tsr` into `routeTree.gen.ts` — never edit that file manually.

```typescript
// Route module pattern
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/sessions/')({
  component: SessionsPage,
})
```

Root route (`__root.tsx`) wraps all pages in `<AppShell>`.

## Path Alias

All intra-package imports use the `@/` alias (maps to `packages/dashboard/src/`):

```typescript
// CORRECT
import { Card } from '@/components/ui/Card'
import { useHealth } from '@/hooks/useQueries'
import type { Session } from '@/lib/schemas'

// WRONG — relative cross-directory import
import { Card } from '../../components/ui/Card'
```

Within the same directory, `./sibling` relative imports are fine.

## `mergeClassNames()` for Class Merging

Use `mergeClassNames()` from `@/components/ui/utils` to merge conditional class
names (renamed from the shadcn-idiom `cn` — a single-letter abbreviation that
the-posture's no-abbreviations rule rejects regardless of how common the idiom
is, per `naming-and-style.md`):

```typescript
import { mergeClassNames } from '@/components/ui/utils'

<div className={mergeClassNames('base-class', isActive && 'active-class', className)}>
```

## No Magic Tailwind Numbers

Tailwind arbitrary values (`text-[0.65rem]`, `py-[2px]`) are banned. Use standard scale tokens or the custom design tokens above. Gated by `scanner:react-doctor` (see Enforcement) — arbitrary `class-[value]` tokens drop the dashboard score, with a ≥97 floor.

**`text-xs` (12px) is the smallest font size.** The dashboard's old sub-12px labels (`text-[9px]` / `[10px]` / `[11px]`) were migrated up to `text-xs` (the smallest size in Tailwind's default scale). Do not reintroduce smaller type — neither via arbitrary `text-[Npx]` values nor via custom `@theme --text-*` tokens below `text-xs`. If a label feels too large at `text-xs`, that is a layout/density signal to address in the layout, not a reason to mint a tinier font.
