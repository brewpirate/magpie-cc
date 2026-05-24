import type React from 'react'
import { createContext, useState } from 'react'

type SetFilterBar = (content: React.ReactNode) => void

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
