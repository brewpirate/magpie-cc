import type React from 'react'
import { createContext, useContext, useEffect, useState } from 'react'

type SetFilterBar = (content: React.ReactNode) => void

const FilterBarContext = createContext<SetFilterBar>(() => {})

export function FilterBarProvider({ children }: { children: React.ReactNode }) {
  const [content, setContent] = useState<React.ReactNode>(null)

  return (
    <FilterBarContext.Provider value={setContent}>
      <FilterBarSlot content={content} />
      {children}
    </FilterBarContext.Provider>
  )
}

function FilterBarSlot({ content }: { content: React.ReactNode }) {
  if (!content) return null
  return (
    <div className="shrink-0 border-border border-b bg-background px-6 py-2">
      {content}
    </div>
  )
}

/**
 * Mounts `content` into the AppShell filter bar while the calling component
 * is mounted. Pass a memoized node to avoid update loops:
 *
 * @example
 * const bar = useMemo(() => <MyFilters range={range} />, [range])
 * useFilterBar(bar)
 */
export function useFilterBar(content: React.ReactNode): void {
  const setFilterBar = useContext(FilterBarContext)
  useEffect(() => {
    setFilterBar(content)
    return () => setFilterBar(null)
  }, [content, setFilterBar])
}
