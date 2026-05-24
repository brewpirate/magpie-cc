import type React from 'react'
import { createContext, useState } from 'react'

type SetFilterBar = (content: React.ReactNode) => void

const FilterBarContext = createContext<SetFilterBar>(() => {})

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
