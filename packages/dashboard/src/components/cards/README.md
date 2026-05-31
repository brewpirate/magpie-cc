# `cards/` — the card library, grouped by category

Each subfolder is a **card category**: a card's *type* in the library, and the
folder a fresh agent looks in to find "the tokens cards." This structure
implements Piece 4 of the design doc
(`.local/plans/card-library-pages.md`).

## Categories

| Folder | Meaning |
|---|---|
| `live/` | Real-time status cards (account switcher, Claude status, live sessions, usage history) |
| `metrics/` | Aggregate quality/efficiency metrics (cache efficiency, edit acceptance, productivity, hook activity) |
| `outcomes/` | Session-outcome breakdowns (session outcomes, cost by outcome, project breakdown) |
| `tokens/` | Token-usage cards (tokens timeline) |
| `tools/` | Tool/agent activity (tool latency, agent fan-out) |
| `highlights/` | Single-stat highlight tiles (longest session, highest tokens, clean run) |
| `pressure/` | System runtime-pressure cards (system pressure) |
| `session/` | **Entity-scoped** — cards bound to one `sessionId`. Empty in v1. |
| `project/` | **Entity-scoped** — cards bound to one project `$hash`. Empty in v1. |

## Two build-time taxonomy decisions

The design doc marks its category list "illustrative — finalize at build
time." Two finalizations, made when these cards were relocated here:

- **`pressure` was added.** `PressurePanel` (`system-pressure`) is its own
  "System Pressure" section on `/` and is a distinct runtime-pressure card
  type; folding it into `metrics` would be semantically muddy, so it has its
  own folder.
- **`ProjectBreakdownCard` lives in `outcomes/`, not `project/`.** Its name
  suggests the entity-scoped `project/` folder, but it is a *global* breakdown
  chart, not a single-project card. A card's folder category is its type,
  independent of which page section places it (this card is laid out in the
  "Tools & Activity" section on `/`).

## Not in the library

Page chrome — `AttentionBar`, `KpiRow`, `WindowControlBar`,
`SystemHealthStrip`, `SectionLabel` — are **not** library cards and stay under
`components/panels/` / `components/ui/`. Only registry-eligible cards live here.

## The `CardCategory` type

The category vocabulary will be expressed as a `CardCategory` TypeScript union
when the card registry (Slice 1) lands — the registry is its first consumer.
It is intentionally *not* defined yet: an unconsumed type-only module is an
unreachable file that trips knip's unused-files gate. This README is the
source of truth for the taxonomy until the registry consumes it.
