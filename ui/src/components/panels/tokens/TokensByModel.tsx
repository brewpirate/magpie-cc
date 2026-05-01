import { useTokensByModel } from "@/hooks/useQueries";
import type { TokensQuery } from "@/lib/api";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { SkeletonCard } from "@/components/ui/Skeleton";
import { PanelError } from "@/components/ui/PanelError";

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function fmtCost(n: number | null): string {
  if (n == null) return "—";
  if (n >= 100) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}

export function TokensByModel({ query }: { query: TokensQuery }) {
  const { data, isLoading, isError, error } = useTokensByModel(query);
  if (isLoading) return <SkeletonCard />;
  if (isError) return <PanelError error={error} label="by model" />;
  if (!data || data.models.length === 0) {
    return (
      <Card>
        <CardHeader><CardTitle>By model</CardTitle></CardHeader>
        <p className="text-xs text-text-subtle py-2">No data</p>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader><CardTitle>By model</CardTitle></CardHeader>
      <div className="space-y-2">
        {data.models.map((m) => (
          <div key={m.model} className="text-xs">
            <div className="flex justify-between mb-1">
              <span className="font-mono text-text">{m.model}</span>
              <span className="font-mono text-text-dim">
                {fmtToks(m.effective_tokens)} · {fmtCost(m.cost_usd)}
              </span>
            </div>
            <div className="h-2 bg-surface-2 rounded overflow-hidden">
              <div
                className="h-full bg-accent"
                style={{ width: `${(m.share * 100).toFixed(1)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
