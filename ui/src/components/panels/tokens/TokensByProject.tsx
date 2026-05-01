import { useTokensByProject } from "@/hooks/useQueries";
import type { TokensQuery } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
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

function shortCwd(c: string): string {
  return c.replace(/^\/(?:home|Users)\/[^/]+/, "~");
}

export function TokensByProject({
  query,
  onSelectCwd,
}: {
  query: TokensQuery;
  onSelectCwd: (cwd: string) => void;
}) {
  const { data, isLoading, isError, error } = useTokensByProject(query);
  if (isLoading) return <SkeletonCard />;
  if (isError) return <PanelError error={error} label="by project" />;
  if (!data || data.projects.length === 0) {
    return (
      <Card>
        <CardHeader><CardTitle>By project</CardTitle></CardHeader>
        <p className="text-xs text-text-subtle py-2">No data</p>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>By project</CardTitle>
        <CardDescription>
          Click a row to filter the page to that cwd. Top 10 by effective tokens; rest folded into "other".
        </CardDescription>
      </CardHeader>
      <div className="space-y-1">
        {data.projects.map((p) => {
          const isOther = p.cwd === "other";
          return (
            <button
              key={p.cwd}
              onClick={() => !isOther && onSelectCwd(p.cwd)}
              disabled={isOther}
              className={`w-full text-left text-xs ${
                isOther ? "cursor-default opacity-60" : "cursor-pointer hover:bg-surface-2/50"
              } px-2 py-1.5 rounded`}
            >
              <div className="flex justify-between mb-1">
                <span className="font-mono text-text truncate pr-2">
                  {isOther ? "other" : shortCwd(p.cwd)}
                </span>
                <span className="font-mono text-text-dim shrink-0">
                  {fmtToks(p.effective_tokens)} · {fmtCost(p.cost_usd)}
                </span>
              </div>
              <div className="h-1.5 bg-surface-2 rounded overflow-hidden">
                <div
                  className={`h-full ${isOther ? "bg-text-subtle" : "bg-accent"}`}
                  style={{ width: `${(p.share * 100).toFixed(1)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
