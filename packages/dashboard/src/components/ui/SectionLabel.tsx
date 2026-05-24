import type React from 'react'

/**
 * Section divider — an accent dot, a kicker label, an optional muted hint,
 * and a hairline rule that fills the remaining width. Used to group panels
 * into labelled bands on the dashboard's long-scroll pages.
 */
export function SectionLabel({
  label,
  hint,
}: {
  label: string
  hint?: string
}): React.ReactElement {
  return (
    <div className="flex items-center gap-3 pb-3">
      <span aria-hidden className="size-1.5 rounded-full bg-primary" />
      <span className="kicker">{label}</span>
      {hint && (
        <span className="font-mono text-muted-foreground text-xs">{hint}</span>
      )}
      <span className="ml-1 flex-1 border-border border-t" />
    </div>
  )
}
