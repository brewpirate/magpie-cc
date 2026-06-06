import type React from 'react'
import { createContext, useContext } from 'react'
import type { RangePreset, StandardRange } from '@/lib/schemas'

/**
 * The shared inputs a page supplies to every card rendered on it. A
 * library card reads what it needs from here instead of taking a bespoke
 * prop from a parent that hand-placed it — "every page has the core parts
 * to make all the cards work" (design doc Piece 2,
 * `.local/plans/card-library-pages.md`).
 *
 * Slice 1 carried only `range`. The `/tokens` route conversion (#338)
 * adds the richer inputs the Tokens cards consume — a custom `from`/`to`
 * window, a cwd filter, an account facet, and a cwd-drilldown setter.
 * Every added field is **optional** so the Main page's
 * `<PageProvider range={range}>` usage stays byte-for-byte unchanged: a
 * card that reads `window` / `cwd` / `account` / `onSelectCwd` simply
 * gets `undefined` on a page that doesn't supply them. Inputs are added
 * here only when a card actually consumes them — not speculatively.
 */
export interface PageContextValue {
  /**
   * The active named-range preset. Always present — it's the Main-page
   * baseline. On the Tokens page it is the fallback a card falls back to
   * only when {@link PageContextValue.window} is absent (a custom from/to
   * window takes precedence — see `useTokensQuery`).
   *
   * Project-detail (`/projects/$hash`) cards must NOT read this field: that
   * route only sets it to a placeholder `'7d'` to satisfy the required type,
   * because its real range can be `'all'` (outside {@link StandardRange}).
   * The project range lives in {@link PageContextValue.projectRange}, read via
   * `useProjectCardScope()` — reading `range` there gets the stale placeholder.
   */
  range: StandardRange
  /**
   * A custom `[from, to]` window the page is showing instead of a named
   * preset. When present it wins over {@link PageContextValue.range} for
   * every card that builds a window query. Absent on pages that only
   * offer named ranges (e.g. the Main page).
   */
  window?: { from: string; to: string }
  /**
   * The active working-directory (project) filter, when the page scopes
   * its cards to a single cwd. Absent when no cwd filter is applied;
   * cards thread it into their token queries so the whole page narrows to
   * one project at once.
   */
  cwd?: string
  /**
   * The active account-facet filter (issue #306, Phase 4), when the page
   * scopes its cards to one Claude account. Absent when no account filter
   * is applied; threaded into token queries as `account_id`.
   */
  account?: string
  /**
   * Drilldown setter a card calls to apply the page's cwd filter — e.g.
   * clicking a project slice in the by-project breakdown narrows the whole
   * page to that cwd. The page supplies it; cards that offer a
   * cwd-drilldown affordance (by-project, the treemap) read it from here
   * instead of taking a bespoke `onSelectCwd` prop. Absent on pages with
   * no cwd-drilldown.
   */
  onSelectCwd?: (cwd: string) => void
  /**
   * The session this page is scoped to, when the page is an entity-scoped
   * session view (`/sessions/$id`). The session-detail cards
   * (context window, token breakdown, skills, tools, tasks, git, struggle,
   * timeline) read it from here instead of taking a bespoke `sessionId`
   * prop, so the registry can place them by id alone (#338 — the first
   * entity-scoped route conversion). Absent on every non-session page; a
   * session card therefore renders an empty state if it ever finds no
   * `sessionId` in context, which only happens outside the session page's
   * provider (e.g. a unit test).
   */
  sessionId?: string
  /**
   * The project this page is scoped to, when the page is an entity-scoped
   * project view (`/projects/$hash`) — the project's content hash. The
   * project-detail cards read it from here instead of taking a bespoke
   * `hash` prop, so the registry can place them by id alone. Absent on every
   * non-project page.
   */
  projectHash?: string
  /**
   * The active range on a project-detail page. Distinct from
   * {@link PageContextValue.range} because the project view's range vocabulary
   * includes `'all'` (a single project's history is bounded), which the shared
   * `StandardRange` deliberately excludes. Kept as a separate field rather than
   * widening `range`, so the token / main cards that consume `range` keep their
   * narrower `StandardRange` contract. Absent off the project page.
   */
  projectRange?: RangePreset
}

/**
 * Page context. The default (`range: '7d'`) only applies to a card rendered
 * OUTSIDE a {@link PageProvider} — e.g. in a unit test — so a card never
 * throws for lack of a provider. On a real page the provider always supplies
 * the resolved range, so this default is a safety floor, not a live value.
 *
 * Mirrors the house pattern of `hooks/refresh-intervals-context.ts` and
 * `components/layout/FilterBarContext.tsx`: `createContext<T>(default)` →
 * exported provider → exported `use*` hook.
 */
const PageContext = createContext<PageContextValue>({ range: '7d' })

/**
 * Supplies the page-level inputs to the card tree beneath it. It is a thin,
 * read-only bridge over the inputs the page already owns — the page route
 * (e.g. `routes/index.tsx`, `routes/tokens.tsx`) remains the authority for
 * range / window / cwd / account (URL search params + `WindowControlBar` +
 * range persistence); this provider just publishes the resolved values into
 * context so cards can drop their bespoke props.
 *
 * Every field but `range` is optional: the Main page passes only `range`,
 * exactly as before this extension, and its cards see the rest as
 * `undefined`. The Tokens page passes the full set.
 *
 * @param range - The resolved active named-range preset the page is showing.
 * @param window - The custom `[from, to]` window, when the page is on a
 *   custom span instead of a named range. Omitted on named-range pages.
 * @param cwd - The active working-directory filter, when one is applied.
 * @param account - The active account-facet filter, when one is applied.
 * @param onSelectCwd - Drilldown setter cards call to apply a cwd filter,
 *   when the page offers cwd-drilldown.
 * @param sessionId - The session this page is scoped to, on the
 *   `/sessions/$id` entity-scoped view. Omitted on every other page.
 * @param projectHash - The project this page is scoped to, on the
 *   `/projects/$hash` entity-scoped view. Omitted on every other page.
 * @param projectRange - The project view's active range (may be `'all'`,
 *   unlike the `StandardRange` `range`). Omitted off the project page.
 */
export function PageProvider({
  range,
  window,
  cwd,
  account,
  onSelectCwd,
  sessionId,
  projectHash,
  projectRange,
  children,
}: {
  range: StandardRange
  window?: { from: string; to: string }
  cwd?: string
  account?: string
  onSelectCwd?: (cwd: string) => void
  sessionId?: string
  projectHash?: string
  projectRange?: RangePreset
  children: React.ReactNode
}): React.ReactElement {
  return (
    <PageContext.Provider
      value={{
        range,
        window,
        cwd,
        account,
        onSelectCwd,
        sessionId,
        projectHash,
        projectRange,
      }}
    >
      {children}
    </PageContext.Provider>
  )
}

/**
 * Reads the page-level inputs from context — `range` plus the optional
 * `window` / `cwd` / `account` / `onSelectCwd` / `sessionId` / `projectHash` /
 * `projectRange` fields. Library cards call this instead of taking those as
 * props, so the same card can be placed on any page without the page
 * hand-threading them in.
 */
export function usePageContext(): PageContextValue {
  return useContext(PageContext)
}
