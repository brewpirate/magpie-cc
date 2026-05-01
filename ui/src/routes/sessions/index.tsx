import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useSessions } from "@/hooks/useQueries";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { SkeletonCard, EmptyState } from "@/components/ui/Skeleton";
import type { Session } from "@/lib/api";

type Range = "today" | "7d" | "30d";

export const Route = createFileRoute("/sessions/")({ component: SessionsListPage });

function fmtK(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`;
  return String(n);
}
function relTime(ts: string | null) {
  if (!ts) return "—";
  const d = Date.now() - new Date(ts).getTime();
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`;
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return `${Math.floor(d / 86_400_000)}d ago`;
}
function stopReasonColor(r: string | null) {
  if (!r) return "text-text-subtle";
  if (r === "end_turn") return "text-status-green";
  if (r === "max_tokens") return "text-status-amber";
  if (r.includes("error")) return "text-status-red";
  return "text-text-dim";
}

function SessionsListPage() {
  const [range, setRange] = useState<Range>("7d");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const limit = 50;

  const params = useMemo<Record<string, string>>(() => {
    const p: Record<string, string> = { range, page: String(page), limit: String(limit) };
    if (errorsOnly) p.has_errors = "true";
    return p;
  }, [range, errorsOnly, page]);

  const { data, isLoading } = useSessions(params);
  const sessions = data?.sessions ?? [];
  const total = data?.total ?? 0;

  const filtered = useMemo(() => {
    if (!search.trim()) return sessions;
    const q = search.trim().toLowerCase();
    return sessions.filter((s) =>
      (s.title ?? "").toLowerCase().includes(q) ||
      (s.cwd ?? "").toLowerCase().includes(q) ||
      s.session_id.toLowerCase().includes(q),
    );
  }, [sessions, search]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-mono text-text">Sessions</h1>
        <span className="text-xs text-text-subtle font-mono">{total.toLocaleString()} total</span>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <div className="flex items-center gap-1 border border-border rounded-lg overflow-hidden">
            {(["today", "7d", "30d"] as const).map((r) => (
              <button
                key={r}
                onClick={() => { setRange(r); setPage(1); }}
                className={`px-3 py-1 text-xs font-mono ${range === r ? "bg-surface-2 text-text" : "text-text-subtle hover:text-text"}`}
              >
                {r}
              </button>
            ))}
          </div>
          <button
            onClick={() => { setErrorsOnly((v) => !v); setPage(1); }}
            className={`px-3 py-1 text-xs font-mono border rounded-lg ${errorsOnly ? "border-status-red text-status-red bg-status-red/5" : "border-border text-text-subtle hover:text-text"}`}
          >
            Errors only
          </button>
          <input
            type="search"
            placeholder="Search title / cwd / id…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ml-auto min-w-[16rem] flex-1 max-w-md px-3 py-1 text-xs font-mono bg-surface-2 border border-border rounded-lg text-text placeholder:text-text-subtle focus:outline-none focus:border-accent"
          />
        </div>

        <CardHeader><CardTitle className="sr-only">Session list</CardTitle></CardHeader>

        {isLoading ? (
          <SkeletonCard />
        ) : filtered.length === 0 ? (
          <EmptyState message="No sessions match these filters" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-text-subtle border-b border-border">
                  <th className="text-left py-2 font-mono font-normal">Title / CWD</th>
                  <th className="text-right py-2 font-mono font-normal">Tokens</th>
                  <th className="text-right py-2 font-mono font-normal hidden sm:table-cell">Model</th>
                  <th className="text-right py-2 font-mono font-normal">Result</th>
                  <th className="text-right py-2 font-mono font-normal">When</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s: Session) => (
                  <tr key={s.session_id} className="border-b border-border/40 hover:bg-surface-2/40 transition-colors group">
                    <td className="py-2 pr-4 max-w-xl">
                      <Link
                        to="/sessions/$id"
                        params={{ id: s.session_id }}
                        className="block hover:text-accent transition-colors"
                      >
                        <p className="text-text truncate group-hover:text-accent">
                          {s.title ?? `session:${s.session_id.slice(0, 8)}`}
                        </p>
                        {s.cwd && (
                          <p className="text-text-subtle font-mono truncate">
                            {s.cwd.replace(/^\/(?:home|Users)\/[^/]+/, "~")}
                          </p>
                        )}
                      </Link>
                    </td>
                    <td className="text-right font-mono text-text tabular-nums">{fmtK(s.total_tokens)}</td>
                    <td className="text-right font-mono text-text-subtle hidden sm:table-cell">
                      {s.model?.replace("claude-", "") ?? "—"}
                    </td>
                    <td className={`text-right font-mono ${stopReasonColor(s.stop_reason)}`}>
                      {s.error_count > 0 ? `${s.error_count} err` : (s.stop_reason ?? "—")}
                    </td>
                    <td className="text-right font-mono text-text-subtle">{relTime(s.started_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex justify-between items-center mt-3 pt-2 border-t border-border">
            <button
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="text-xs font-mono text-text-subtle hover:text-text disabled:opacity-30"
            >
              ← prev
            </button>
            <span className="text-xs text-text-subtle font-mono">
              page {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="text-xs font-mono text-text-subtle hover:text-text disabled:opacity-30"
            >
              next →
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
