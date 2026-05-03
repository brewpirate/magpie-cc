export function Tile({
  label,
  value,
  accent,
  sublabel,
}: {
  label: string
  value: string
  accent?: boolean
  sublabel?: string
}) {
  return (
    <div className="flex animate-fade-in flex-col gap-1 rounded-card border border-border bg-surface p-5">
      <span className="kicker">{label}</span>
      <span
        className={`font-bold font-mono text-3xl tracking-tight ${accent ? 'text-status-red' : 'text-text'}`}
      >
        {value}
      </span>
      {sublabel && <span className="text-text-dim text-xs">{sublabel}</span>}
    </div>
  )
}
