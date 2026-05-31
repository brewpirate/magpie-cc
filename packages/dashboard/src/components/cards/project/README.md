# `cards/project/` — entity-scoped project cards

Empty in v1, scaffolded ahead of its contents (design doc Piece 4,
`.local/plans/card-library-pages.md`).

Cards in this category are **bound to a single project** (project `$hash`) —
e.g. one project's cache trend, memory list, or subagent breakdown. They are
not on the v1 card registry, which lists only globally-filterable cards driven
by page-level inputs (range / account / project filter). When entity-scoped
cards are registered in a later slice, their components move here.

Note: `ProjectBreakdownCard` is **not** one of these — it is a global breakdown
chart and lives under `cards/outcomes/`. This folder is for cards pinned to one
specific project instance.

The folder exists now so the destination is fixed before the cards do (per the
`feedback_agent_driven_project_design` memory: scaffold destinations rather
than wait for the cluster to form).
