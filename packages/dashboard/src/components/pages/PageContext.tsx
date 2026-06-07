import type React from 'react'
import { createContext, useContext } from 'react'
import type { RangePreset } from '@/lib/schemas'

/**
 * The one uniform, complete set of inputs a page supplies to every card
 * rendered on it. A library card reads what it needs from here instead of
 * taking a bespoke prop from a parent that hand-placed it — "every page has the
 * core parts to make all the cards work" (design doc Piece 2,
 * `.local/plans/card-library-pages.md`).
 *
 * **This is THE card-input contract.** Every field below is always present
 * (never `undefined`): a field a page doesn't supply reads as `null` (or the
 * documented default for `range` / `onSelectCwd`), not as a missing key. A card
 * therefore reads a single, predictable shape regardless of which page placed
 * it. Future cards/pages extend THIS shape — they do not invent a parallel
 * field alongside it (the history this replaced: successive agent sessions each
 * added an optional field, a fake placeholder `range`, and a parallel
 * `projectRange`, none seeing the whole view — see
 * `docs/plans/card-input-standardization.md`).
 *
 * Add a field here only when a card actually consumes it — not speculatively —
 * and when you add one, make it definite-nullable (`T | null`) with a `null`
 * default, so the "always-present, `null`-when-absent" invariant holds.
 */
export interface PageInputs {
  /**
   * The ONE active range the page is showing. A {@link RangePreset}, so `'all'`
   * is allowed — the project-detail page's range vocabulary includes it (a
   * single project's history is bounded). Defaults to `'7d'` when a page does
   * not supply one.
   *
   * Token-query and day-count seams (`TokensQuery` / `RANGE_DAYS`) can't express
   * `'all'`; those call sites narrow it through `toStandardRange()` (see
   * `@/lib/schemas`). The other range-reading cards pass `range` to api
   * functions typed `range: string`, so they take it as-is.
   */
  range: RangePreset
  /**
   * A custom `[from, to]` span the page is showing instead of a named preset.
   * `null` when the page is on a named range (e.g. the Main page) — when
   * present it wins over {@link PageInputs.range} for every card that builds a
   * window query (see `useTokensQuery`).
   */
  window: { from: string; to: string } | null
  /**
   * The active working-directory (project) filter, when the page scopes its
   * cards to a single cwd. `null` when no cwd filter is applied; cards thread it
   * into their token queries so the whole page narrows to one project at once.
   */
  cwd: string | null
  /**
   * The active account-facet filter (issue #306, Phase 4), when the page scopes
   * its cards to one Claude account. `null` when no account filter is applied;
   * threaded into token queries as `account_id`.
   */
  account: string | null
  /**
   * The session this page is scoped to, when the page is an entity-scoped
   * session view (`/sessions/$id`) — the session id. The session-detail cards
   * (context window, token breakdown, skills, tools, tasks, git, struggle,
   * timeline) read it from here instead of taking a bespoke `sessionId` prop, so
   * the registry can place them by id alone (#338 — the first entity-scoped
   * route conversion). `null` on every non-session page.
   */
  sessionId: string | null
  /**
   * The project this page is scoped to, when the page is an entity-scoped
   * project view (`/projects/$hash`) — the project's content hash. The
   * project-detail cards read it from here (via `useProjectCardScope`) instead
   * of taking a bespoke `hash` prop, so the registry can place them by id alone.
   * `null` on every non-project page.
   */
  projectHash: string | null
  /**
   * Drilldown setter a card calls to apply the page's cwd filter — e.g. clicking
   * a project slice in the by-project breakdown narrows the whole page to that
   * cwd. The page supplies it; cards that offer a cwd-drilldown affordance
   * (by-project, the treemap) read it from here instead of taking a bespoke
   * `onSelectCwd` prop. Defaults to a no-op on pages with no cwd-drilldown, so a
   * card can always call it without a presence check.
   */
  onSelectCwd: (cwd: string) => void
}

/**
 * The complete default {@link PageInputs}. Applies to a card rendered OUTSIDE a
 * {@link PageProvider} — e.g. in a unit test — so a card never throws for lack
 * of a provider, AND it is the fill-in source for {@link PageProvider}: a page
 * passes only the fields it has and the provider layers them over this default
 * to produce a complete value. Every field is set here, matching the
 * "always-present, `null`-when-absent" invariant of {@link PageInputs}.
 */
const PAGE_INPUTS_DEFAULT: PageInputs = {
  range: '7d',
  window: null,
  cwd: null,
  account: null,
  sessionId: null,
  projectHash: null,
  onSelectCwd: (): void => {},
}

/**
 * Page context. The default is the complete {@link PAGE_INPUTS_DEFAULT} so a
 * card rendered outside a {@link PageProvider} still reads a full, valid shape.
 *
 * Mirrors the house pattern of `hooks/refresh-intervals-context.ts` and
 * `components/layout/FilterBarContext.tsx`: `createContext<T>(default)` →
 * exported provider → exported `use*` hook.
 */
const PageContext = createContext<PageInputs>(PAGE_INPUTS_DEFAULT)

/**
 * Supplies the page-level inputs to the card tree beneath it. It is a thin,
 * read-only bridge over the inputs the page already owns — the page route
 * (e.g. `routes/index.tsx`, `routes/tokens.tsx`) remains the authority for
 * range / window / cwd / account (URL search params + `WindowControlBar` +
 * range persistence); this provider just publishes the resolved values into
 * context so cards can drop their bespoke props.
 *
 * Every input is optional: a page passes only the fields it has, and this
 * provider layers them over {@link PAGE_INPUTS_DEFAULT} to produce the complete
 * {@link PageInputs} that {@link usePageContext} returns. Because the props are
 * a `Partial<PageInputs>`, a page may also pass `undefined` for an absent field
 * (e.g. `cwd={search.cwd}` where `search.cwd` is `string | undefined`); the
 * `?? default` fill below converts that `undefined` to the field's `null` (or
 * documented) default, so the published value always satisfies the
 * "always-present, `null`-when-absent" invariant.
 *
 * @param range - The resolved active range the page is showing. Defaults to
 *   `'7d'` when omitted.
 * @param window - The custom `[from, to]` span, when the page is on a custom
 *   window instead of a named range. Defaults to `null`.
 * @param cwd - The active working-directory filter, when one is applied.
 *   Defaults to `null`.
 * @param account - The active account-facet filter, when one is applied.
 *   Defaults to `null`.
 * @param sessionId - The session this page is scoped to, on the
 *   `/sessions/$id` entity-scoped view. Defaults to `null`.
 * @param projectHash - The project this page is scoped to, on the
 *   `/projects/$hash` entity-scoped view. Defaults to `null`.
 * @param onSelectCwd - Drilldown setter cards call to apply a cwd filter, when
 *   the page offers cwd-drilldown. Defaults to a no-op.
 */
export function PageProvider({
  range,
  window,
  cwd,
  account,
  sessionId,
  projectHash,
  onSelectCwd,
  children,
}: Partial<PageInputs> & {
  children: React.ReactNode
}): React.ReactElement {
  // Layer the page-supplied inputs over the complete default, so each field is
  // always present in the published value. `?? default` also folds an explicit
  // `undefined` (a page passing a `string | undefined` search param) down to
  // the field's `null` / documented default.
  const value: PageInputs = {
    range: range ?? PAGE_INPUTS_DEFAULT.range,
    window: window ?? PAGE_INPUTS_DEFAULT.window,
    cwd: cwd ?? PAGE_INPUTS_DEFAULT.cwd,
    account: account ?? PAGE_INPUTS_DEFAULT.account,
    sessionId: sessionId ?? PAGE_INPUTS_DEFAULT.sessionId,
    projectHash: projectHash ?? PAGE_INPUTS_DEFAULT.projectHash,
    onSelectCwd: onSelectCwd ?? PAGE_INPUTS_DEFAULT.onSelectCwd,
  }
  return <PageContext.Provider value={value}>{children}</PageContext.Provider>
}

/**
 * Reads the complete {@link PageInputs} from context — `range`, `window`,
 * `cwd`, `account`, `sessionId`, `projectHash`, and `onSelectCwd`, every field
 * always present. Library cards call this instead of taking those as props, so
 * the same card can be placed on any page without the page hand-threading them
 * in.
 */
export function usePageContext(): PageInputs {
  return useContext(PageContext)
}
