# `cards/session/` — entity-scoped session cards

Empty in v1, scaffolded ahead of its contents (design doc Piece 4,
`.local/plans/card-library-pages.md`).

Cards in this category are **bound to a single session** (`sessionId`) — e.g. a
single session's conversation panel, context-window timeline, or tool log.
They are not on the v1 card registry, which lists only globally-filterable
cards driven by page-level inputs (range / account / project filter). When
entity-scoped cards are registered in a later slice, their components move
here.

The folder exists now so the destination is fixed before the cards do (per the
`feedback_agent_driven_project_design` memory: scaffold destinations rather
than wait for the cluster to form).
