import { useTokensSummary } from "@/hooks/useQueries";
import type { TokensQuery } from "@/lib/api";
import { Tile } from "@/components/ui/Tile";
import { Skeleton } from "@/components/ui/Skeleton";

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function fmtCost(n: number): string {
  if (n >= 100) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}

function fmtBurn(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K tok/min`;
  return `${n} tok/min`;
}

export function TokensKpiStrip({ query }: { query: TokensQuery }) {
  const { data, isLoading } = useTokensSummary(query);

  if (isLoading)
    return (
      <div className="grid grid-cols-4 gap-4 mb-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
    );
  if (!data) return null;

  const savings =
    data.savings_pct != null
      ? `-${(data.savings_pct * 100).toFixed(0)}% vs raw`
      : undefined;

  return (
    <div className="grid grid-cols-4 gap-4 mb-4">
      <Tile label="total tokens" value={fmtTokens(data.total_tokens)} />
      <Tile
        label="effective tokens"
        value={fmtTokens(data.effective_tokens)}
        sublabel={savings}
      />
      <Tile label="cost" value={fmtCost(data.cost_usd)} />
      <Tile
        label="peak burn"
        value={data.peak_burn_rate ? fmtBurn(data.peak_burn_rate.tok_per_min) : "—"}
        sublabel={data.peak_burn_rate?.ts}
      />
    </div>
  );
}
