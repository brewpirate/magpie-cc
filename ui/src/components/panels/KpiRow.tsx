import { useSummary } from "@/hooks/useQueries";
import { Skeleton } from "@/components/ui/Skeleton";

function fmtNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function Tile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="bg-surface border border-border rounded-card p-5 flex flex-col gap-1 animate-fade-in">
      <span className="kicker">{label}</span>
      <span className={`text-3xl font-bold font-mono tracking-tight ${accent ? "text-status-red" : "text-text"}`}>{value}</span>
    </div>
  );
}

export function KpiRow() {
  const { data, isLoading } = useSummary();
  if (isLoading) return <div className="grid grid-cols-4 gap-4 mb-6">{Array.from({length:4}).map((_,i)=><Skeleton key={i} className="h-20" />)}</div>;
  if (!data) return null;
  return (
    <div className="grid grid-cols-4 gap-4 mb-6">
      <Tile label="sessions today" value={fmtNum(data.today_sessions)} />
      <Tile label="tokens today" value={fmtNum(data.today_tokens)} />
      <Tile label="tool calls" value={fmtNum(data.today_tools)} />
      <Tile label="errors" value={fmtNum(data.today_errors)} accent={data.today_errors > 0} />
    </div>
  );
}
