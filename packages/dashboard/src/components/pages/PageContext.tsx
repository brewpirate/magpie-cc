import type React from 'react'
import { createContext, useContext } from 'react'
import type { StandardRange } from '@/lib/schemas'

/**
 * The shared inputs a page supplies to every card rendered on it. A
 * library card reads what it needs from here instead of taking a bespoke
 * prop from a parent that hand-placed it — "every page has the core parts
 * to make all the cards work" (design doc Piece 2,
 * `.local/plans/card-library-pages.md`).
 *
 * Slice 1 carries only `range`. Future page-level inputs (account filter,
 * project filter) are added here when a card actually consumes them — not
 * speculatively.
 */
export interface PageContextValue {
  /** The active time window every range-aware card on the page reads. */
  range: StandardRange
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
 * read-only bridge over the range the page already owns — the page route
 * (e.g. `routes/index.tsx`) remains the range authority (URL search param +
 * `WindowControlBar` + range persistence); this provider just publishes the
 * resolved value into context so cards can drop their `range` prop.
 *
 * @param range - The resolved active window the page is currently showing.
 */
export function PageProvider({
  range,
  children,
}: {
  range: StandardRange
  children: React.ReactNode
}): React.ReactElement {
  return (
    <PageContext.Provider value={{ range }}>{children}</PageContext.Provider>
  )
}

/**
 * Reads the page-level inputs (currently `{ range }`) from context. Library
 * cards call this instead of taking a `range` prop, so the same card can be
 * placed on any page without the page hand-threading a window into it.
 */
export function usePageContext(): PageContextValue {
  return useContext(PageContext)
}
