---
name: Migration Task
about: A specific deliverable in the Mastra migration (sub-issue of #95 or one of its phase parents)
title: ''
labels: ['mastra-migration']
assignees: ''
---

<!--
This template matches the structure used throughout the Mastra migration.
See #95 for the roadmap, and recently-completed issues like #96, #102, #130
for examples of what a well-scoped migration issue looks like.
-->

Parent: #
<!-- Optionally: -->
<!-- Depends on: # -->
<!-- Coordinates with: # -->

<!-- Mastra docs link, if relevant -->

## Context

<!-- Why this change is being made. What problem does it solve? What did the
research / earlier session reveal? Be specific enough that an agent picking
this up later can understand the motivation. -->

## Target

<!-- What the system looks like after this issue ships. Diagrams,
architecture sketches, and concrete behavior descriptions. -->

## Acceptance Criteria

<!-- Group by category (Backend, Frontend, Tests, Runtime Verification,
Cleanup, etc.). Every item should be specific and verifiable. -->

### Category 1
- [ ]
- [ ]

### Tests
- [ ] `bun test` green
- [ ] `bun run check` clean

### Runtime Verification
- [ ]

### Headless Compatibility
- [ ] Works without dashboard
- [ ] See #115

## Existing Utilities to Reuse

<!-- File paths to existing helpers, schemas, components that should be
reused rather than reinvented. -->

-

## Mastra Primitives

<!-- Specific Mastra APIs / patterns this issue uses. -->

-

## Out of Scope

<!-- What this issue does NOT cover. Important — prevents scope creep. -->

-

## Dependencies

<!-- Issues this depends on or coordinates with. -->

- **Depends on**:
- **Coordinates with**:
- **Part of**: #95 Mastra Migration parent (or specific phase parent)
