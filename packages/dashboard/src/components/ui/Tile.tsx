import type React from 'react'

/**
 * Headline-metric tile primitive — label + big monospace value + optional
 * sublabel. Used in the dashboard's KPI rows and "leaderboard" cards
 * (longest session, highest tokens, etc.). `danger` flips the value to
 * the red status token for "bad numbers" framing.
 */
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
