import type React from 'react'
import { createContext, useState } from 'react'

/**
 * The setter a page calls to publish its filter controls into the shared
 * top-of-page slot. Modelled as a plain callback (not a state tuple) because
 * consumers only ever push new content; they never read the current value.
 */
type SetFilterBar = (content: React.ReactNode) => void

/**
 * Carries the filter-bar setter down the tree so any page can inject controls
 * without prop-drilling through the layout. Defaults to a no-op so components
 * rendered outside a {@link FilterBarProvider} (e.g. in tests) stay safe to call.
 */
const FilterBarContext = createContext<SetFilterBar>(() => {})

/**
 * Provides the page-level filter-bar slot. Pages call the context setter to
 * inject filter controls that render in a shared bar above their content; the
 * slot collapses to nothing when no page has set any, so routes that don't
 * filter add no chrome.
 */
export function FilterBarProvider({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  const [content, setContent] = useState<React.ReactNode>(null)

  return (
    <FilterBarContext.Provider value={setContent}>
      <FilterBarSlot content={content} />
      {children}
    </FilterBarContext.Provider>
  )
}

/**
 * Renders the shared filter bar at the top of a page, but only when a page has
 * actually injected content. Returning `null` for the empty case keeps the
 * layout free of an empty bordered strip on routes that don't filter.
 */
function FilterBarSlot({
  content,
}: {
  content: React.ReactNode
}): React.ReactElement | null {
  if (!content) return null
  return (
    <div className="shrink-0 border-border border-b bg-background px-6 py-2">
      {content}
    </div>
  )
}
