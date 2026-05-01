export function Tile({ label, value, accent, sublabel }: {
  label: string;
  value: string;
  accent?: boolean;
  sublabel?: string;
}) {
  return (
    <div className="bg-surface border border-border rounded-card p-5 flex flex-col gap-1 animate-fade-in">
      <span className="kicker">{label}</span>
      <span className={`text-3xl font-bold font-mono tracking-tight ${accent ? "text-status-red" : "text-text"}`}>{value}</span>
      {sublabel && <span className="text-xs text-text-dim">{sublabel}</span>}
    </div>
  );
}
