export function Tile({
  label,
  value,
  primary,
  sublabel,
}: {
  label: string
  value: string
  primary?: boolean
  sublabel?: string
}) {
  return (
    <div className="flex animate-fade-in flex-col gap-1 rounded-card border border-border bg-card p-5">
      <span className="kicker">{label}</span>
      <span
        className={`font-bold font-mono text-3xl tracking-tight ${primary ? 'text-status-red' : 'text-foreground'}`}
      >
        {value}
      </span>
      {sublabel && (
        <span className="text-muted-foreground text-xs">{sublabel}</span>
      )}
    </div>
  )
}
