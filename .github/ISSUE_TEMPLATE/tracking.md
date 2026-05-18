---
name: Tracking Issue
about: Umbrella issue for work whose shape is not yet known — hosts research spikes then phase sub-issues
title: ''
labels: ['tracking']
assignees: ''
---

<!--
A tracking issue is the durable thread for work that's too big or too
uncertain to fit a single issue. Use this template when:

- An investigation has already surfaced multiple distinct problems
- The fix path has meaningful design choices (e.g. backend vs frontend)
- You need parallel research spikes before phases can be defined
- You'd otherwise expand a "small fix" mid-implementation

The issue lives across three states:

1. **Filed**:  problem framed, receipts so far, hypotheses, spike plan
2. **Spiking**: spike findings appended as agents/people report back
3. **Phased**: phases formulated, sub-issues filed and linked here

Do NOT execute fixes from this issue. Fixes live in the phase sub-issues.
-->

## Problem

<!-- One paragraph. What's broken / unclear / blocked. Include the user-
visible symptom if there is one, not just the underlying bug guess. -->

## Receipts so far

<!-- Concrete evidence collected before filing. Tool output, file paths +
line numbers, screenshots. NOT reasoning. If you don't have receipts yet,
your first spike is to gather them. -->

-

## Hypotheses / open questions

<!-- The branches that need to be discriminated. Mark each with a
confidence (0.0-1.0) and what would falsify it. Treat each as something a
spike will resolve, not something to debate inline. -->

- **H1** —
  *Falsified by:*
- **H2** —
  *Falsified by:*

## Research spikes

<!-- Time-boxed investigations, runnable in parallel. Each spike names its
scope (axis: frontend, backend, schema, perf, etc.), its question, and
what its report should contain. Spikes do NOT ship code; they produce
findings. -->

| # | Axis | Question | Time-box | Status |
|---|------|----------|----------|--------|
| S1 | | | | pending |
| S2 | | | | pending |

### Spike findings

<!-- Filled in as each spike reports. Append; do not overwrite. Each
finding should resolve at least one hypothesis above. -->

#### S1 — (pending)

#### S2 — (pending)

## Phases

<!-- Filled in AFTER spike findings are complete. Each phase becomes its
own sub-issue. Keep phases small enough to ship in one PR. Order them by
dependency. -->

<!-- | Phase | Title | Sub-issue | Status | -->
<!-- |-------|-------|-----------|--------| -->
<!-- | P1    |       | #         |        | -->

## Out of scope

<!-- What this tracking issue does NOT cover, even if related. Catches
the natural urge to expand. -->

-

## Decision log

<!-- Running list of design choices made during spikes/phasing. One line
each. Keeps the "why" visible after the fact. -->

- _yyyy-mm-dd_ —
