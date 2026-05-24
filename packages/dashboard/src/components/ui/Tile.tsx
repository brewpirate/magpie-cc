import type React from 'react'

export function Tile({
  label,
  value,
  danger,
  sublabel,
}: {
  label: string
  value: string
  danger?: boolean
  sublabel?: React.ReactNode
}): React.ReactElement {
  return (
    <div className="flex animate-fade-in flex-col gap-1 rounded-card border border-border bg-card p-5">
      <span className="kicker">{label}</span>
      <span
        className={`font-bold font-mono text-3xl tracking-tight ${danger ? 'text-status-red' : 'text-foreground'}`}
      >
        {value}
      </span>
      {sublabel != null && (
        <span className="text-muted-foreground text-xs">{sublabel}</span>
      )}
    </div>
  )
}
