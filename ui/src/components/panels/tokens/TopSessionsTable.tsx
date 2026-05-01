import { useState } from "react";
import { useTokensSessions, useSessionDetails } from "@/hooks/useQueries";
import type { TokensQuery, TokensSessionRow, TokensSort } from "@/lib/api";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Sheet } from "@/components/ui/Sheet";
import { Badge } from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton";
import { PanelError } from "@/components/ui/PanelError";

const COLS: Array<{ key: TokensSort; label: string; align: "left" | "right" }> = [
  { key: "effective", label: "Effective", align: "right" },
  { key: "tokens", label: "Total", align: "right" },
  { key: "cost", label: "Cost", align: "right" },
  { key: "started_at", label: "When", align: "right" },
];

const PAGE_SIZE = 10;

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function fmtCost(n: number | null): string {
  if (n == null) return "—";
  if (n >= 100) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}

function fmtWhen(ts: string | null): string {
  if (!ts) return "—";
  const d = Date.now() - new Date(ts).getTime();
  if (d < 60_000) return `${Math.floor(d / 1000)}s`;
  if (d < 3600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86400_000) return `${Math.floor(d / 3600_000)}h`;
  return `${Math.floor(d / 86400_000)}d`;
}

function shortCwd(c: string | null): string {
  if (!c) return "—";
  return c.replace(/^\/(?:home|Users)\/[^/]+/, "~");
}

function SessionDrawer({
  session,
  onClose,
}: {
  session: TokensSessionRow;
  onClose: () => void;
}) {
  const { data, isLoading, isError, error } = useSessionDetails(session.session_id);
  const d = data as
    | {
        session: { title: string | null };
        tools?: Array<{
          tool_use_id: string;
          tool_name: string;
          ts: string;
          duration_ms: number | null;
          error: string | null;
        }> | null;
      }
    | undefined;
  // Defensive: backend may return tools omitted, null, or as a non-array type
  // for sessions that haven't been parsed yet.
  const tools = Array.isArray(d?.tools) ? d.tools : [];
  return (
    <Sheet
      open
      title={session.title ?? `Session ${session.session_id.slice(0, 8)}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <span className="kicker">CWD</span>
            <p className="font-mono text-text-dim mt-0.5 truncate">
              {shortCwd(session.cwd)}
            </p>
          </div>
          <div>
            <span className="kicker">Model</span>
            <p className="font-mono text-text-dim mt-0.5">{session.model ?? "—"}</p>
          </div>
          <div>
            <span className="kicker">Effective tokens</span>
            <p className="font-mono text-text mt-0.5">
              {session.effective_tokens.toLocaleString()}
            </p>
          </div>
          <div>
            <span className="kicker">Cost</span>
            <p className="font-mono text-text mt-0.5">{fmtCost(session.cost_usd)}</p>
          </div>
        </div>

        <div>
          <p className="kicker mb-2">Tool Timeline</p>
          {isLoading ? (
            <Skeleton className="h-32" />
          ) : isError ? (
            <PanelError error={error} label="session details" />
          ) : (
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {tools.map((t) => (
                <div
                  key={t.tool_use_id}
                  className="flex items-center gap-2 text-xs py-1 border-b border-border/40"
                >
                  <span className="font-mono text-text-subtle shrink-0">
                    {new Date(t.ts).toLocaleTimeString()}
                  </span>
                  <span
                    className={`font-mono font-medium ${
                      t.error ? "text-status-red" : "text-accent"
                    }`}
                  >
                    {t.tool_name}
                  </span>
                  {t.duration_ms != null && (
                    <span className="text-text-subtle ml-auto">{t.duration_ms}ms</span>
                  )}
                  {t.error && (
                    <Badge color="red" className="ml-auto">
                      err
                    </Badge>
                  )}
                </div>
              ))}
              {tools.length === 0 && (
                <p className="text-xs text-text-subtle py-2">No tool calls recorded</p>
              )}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

export function TopSessionsTable({ query }: { query: TokensQuery }) {
  const [sort, setSort] = useState<TokensSort>("effective");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<TokensSessionRow | null>(null);
  const offset = page * PAGE_SIZE;
  const { data, isLoading, isError, error } = useTokensSessions(query, {
    limit: PAGE_SIZE,
    offset,
    sort,
  });

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Top sessions</CardTitle>
            {data && (
              <span className="text-xs text-text-subtle font-mono">
                {data.total} total
              </span>
            )}
          </div>
        </CardHeader>
        {isLoading ? (
          <Skeleton className="h-40" />
        ) : isError ? (
          <PanelError error={error} label="top sessions" />
        ) : !data || data.items.length === 0 ? (
          <p className="text-xs text-text-subtle py-4">
            No sessions in this window
          </p>
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-text-subtle border-b border-border/50">
                  <th className="text-left py-1.5 px-2 font-medium">Title / CWD</th>
                  <th className="hidden sm:table-cell text-left py-1.5 px-2 font-medium">
                    Model
                  </th>
                  {COLS.map((col) => (
                    <th
                      key={col.key}
                      className={`text-${col.align} py-1.5 px-2 font-medium ${
                        sort === col.key ? "text-text" : ""
                      }`}
                    >
                      <button
                        onClick={() => {
                          setSort(col.key);
                          setPage(0);
                        }}
                        className="hover:text-text"
                      >
                        {col.label}
                        {sort === col.key && <span className="ml-1">↓</span>}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((s) => (
                  <tr
                    key={s.session_id}
                    onClick={() => setSelected(s)}
                    className="cursor-pointer hover:bg-surface-2/50 border-b border-border/40"
                  >
                    <td className="py-2 px-2 max-w-xs">
                      <div className="text-text truncate">
                        {s.title ?? `Session ${s.session_id.slice(0, 8)}`}
                      </div>
                      <div className="font-mono text-text-subtle truncate">
                        {shortCwd(s.cwd)}
                      </div>
                    </td>
                    <td className="hidden sm:table-cell py-2 px-2 font-mono text-text-dim">
                      {s.model ?? "—"}
                    </td>
                    <td className="text-right py-2 px-2 font-mono">
                      {fmtNum(s.effective_tokens)}
                    </td>
                    <td className="text-right py-2 px-2 font-mono text-text-dim">
                      {fmtNum(s.total_tokens)}
                    </td>
                    <td className="text-right py-2 px-2 font-mono">
                      {fmtCost(s.cost_usd)}
                    </td>
                    <td className="text-right py-2 px-2 font-mono text-text-dim">
                      {fmtWhen(s.started_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.total > PAGE_SIZE && (
              <div className="flex items-center justify-between mt-3 text-xs">
                <span className="text-text-subtle font-mono">
                  {offset + 1}–{Math.min(offset + PAGE_SIZE, data.total)} of{" "}
                  {data.total}
                </span>
                <div className="flex gap-1">
                  <button
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="px-2 py-1 rounded font-mono text-text-dim hover:text-text disabled:opacity-40 disabled:hover:text-text-dim"
                  >
                    ← prev
                  </button>
                  <button
                    disabled={offset + PAGE_SIZE >= data.total}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-2 py-1 rounded font-mono text-text-dim hover:text-text disabled:opacity-40 disabled:hover:text-text-dim"
                  >
                    next →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
      {selected && (
        <SessionDrawer
          session={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
