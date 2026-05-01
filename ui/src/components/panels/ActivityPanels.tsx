import { useState, useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useSessions, useSessionOutcomes, useTokenUsage } from "@/hooks/useQueries";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { SkeletonCard, EmptyState } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import { BarChart, Bar, XAxis, Tooltip as ReTooltip, ResponsiveContainer, LineChart, Line, YAxis } from "recharts";
import type { Session, OtelEvent } from "@/lib/api";

// ─── Sessions Table ────────────────────────────────────────────────────────

function stopReasonColor(r: string | null) {
  if (!r) return "text-text-subtle";
  if (r === "end_turn") return "text-status-green";
  if (r === "max_tokens") return "text-status-amber";
  if (r.includes("error")) return "text-status-red";
  return "text-text-dim";
}

function fmtK(n: number) { return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(0)}K` : String(n); }

function relTime(ts: string | null) {
  if (!ts) return "—";
  const d = Date.now() - new Date(ts).getTime();
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`;
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return `${Math.floor(d / 86_400_000)}d ago`;
}

export function SessionsTable() {
  const [page, setPage] = useState(0);
  const limit = 20;
  const { data, isLoading } = useSessions({ limit: String(limit), offset: String(page * limit) });
  const sessions = data?.sessions ?? [];
  const total = data?.total ?? 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Sessions</CardTitle>
          <span className="text-xs text-text-subtle font-mono">{total} total</span>
        </div>
      </CardHeader>
      {isLoading ? <SkeletonCard /> : sessions.length === 0 ? <EmptyState message="No sessions" /> : (
        <>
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
                {sessions.map((s: Session) => (
                  <tr key={s.session_id} className="border-b border-border/40 hover:bg-surface-2/40 cursor-pointer transition-colors group">
                    <td className="py-2 pr-4 max-w-xs">
                      <Link
                        to="/sessions/$id"
                        params={{ id: s.session_id }}
                        className="block hover:text-accent transition-colors"
                      >
                        <p className="text-text truncate group-hover:text-accent">{s.title ?? `session:${s.session_id.slice(0, 8)}`}</p>
                        {s.cwd && <p className="text-text-subtle font-mono truncate">{s.cwd.replace(/^\/(?:home|Users)\/[^/]+/, "~")}</p>}
                      </Link>
                    </td>
                    <td className="text-right font-mono text-text tabular-nums">{fmtK(s.total_tokens)}</td>
                    <td className="text-right font-mono text-text-subtle hidden sm:table-cell">{s.model?.replace("claude-", "") ?? "—"}</td>
                    <td className={`text-right font-mono ${stopReasonColor(s.stop_reason)}`}>{s.stop_reason ?? "—"}</td>
                    <td className="text-right font-mono text-text-subtle">{relTime(s.started_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > limit && (
            <div className="flex justify-between items-center mt-3 pt-2 border-t border-border">
              <button disabled={page === 0} onClick={() => setPage(p => p - 1)}
                className="text-xs font-mono text-text-subtle hover:text-text disabled:opacity-30">← prev</button>
              <span className="text-xs text-text-subtle">{page + 1} / {Math.ceil(total / limit)}</span>
              <button disabled={(page + 1) * limit >= total} onClick={() => setPage(p => p + 1)}
                className="text-xs font-mono text-text-subtle hover:text-text disabled:opacity-30">next →</button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

// ─── Heatmap Grid ──────────────────────────────────────────────────────────

function buildHeatmapData(daily: Array<{ date: string; total: number }>) {
  const byDate: Record<string, number> = {};
  for (const d of daily) byDate[d.date] = (byDate[d.date] ?? 0) + d.total;
  const max = Math.max(1, ...Object.values(byDate));

  const today = new Date();
  const cells: Array<{ date: string; count: number; intensity: number }> = [];
  for (let i = 364; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const date = d.toISOString().slice(0, 10);
    const count = byDate[date] ?? 0;
    cells.push({ date, count, intensity: Math.sqrt(count / max) });
  }
  return cells;
}

export function HeatmapGrid() {
  const { data, isLoading } = useTokenUsage("30d");

  if (isLoading) return <SkeletonCard />;

  const daily = (data?.daily ?? []).map(d => ({ date: d.date, total: d.input_tokens + d.output_tokens }));
  const cells = buildHeatmapData(daily);

  const weeks: Array<typeof cells> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return (
    <Card>
      <CardHeader><CardTitle>Token Activity (Past Year)</CardTitle></CardHeader>
      <div className="overflow-x-auto pb-1">
        <div className="flex gap-0.5 min-w-max">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col gap-0.5">
              {week.map(cell => (
                <div
                  key={cell.date}
                  title={`${cell.date}: ${fmtK(cell.count)} tokens`}
                  className="w-3 h-3 rounded-sm transition-colors"
                  style={{ backgroundColor: cell.intensity > 0 ? `rgba(77,124,255,${0.15 + cell.intensity * 0.85})` : "#1a1a27" }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

// ─── Charts Strip ──────────────────────────────────────────────────────────

export function ChartsStrip() {
  const [range, setRange] = useState<"today" | "7d" | "30d">("7d");
  const { data, isLoading } = useSessionOutcomes(range);

  if (isLoading) return <SkeletonCard />;

  const daily = data?.daily ?? [];
  const totals = daily.reduce((a, d) => ({
    ok: a.ok + d.ok,
    errored: a.errored + d.errored,
    truncated: a.truncated + d.truncated,
    rate_limited: a.rate_limited + d.rate_limited,
    unfinished: a.unfinished + d.unfinished,
  }), { ok: 0, errored: 0, truncated: 0, rate_limited: 0, unfinished: 0 });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Session Outcomes</CardTitle>
          <div className="flex gap-1">
            {(["today", "7d", "30d"] as const).map(r => (
              <button key={r} onClick={() => setRange(r)}
                className={`px-2 py-1 rounded text-xs font-mono transition-colors ${range === r ? "bg-accent/20 text-accent" : "text-text-subtle hover:text-text-dim"}`}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-4 mt-2 flex-wrap">
          {[["ok", totals.ok, "#10b981"], ["truncated", totals.truncated, "#f97316"], ["rate-limited", totals.rate_limited, "#f59e0b"], ["errored", totals.errored, "#ef4444"]].map(([l, v, c]) => (
            <div key={l as string} className="flex flex-col">
              <span className="text-xs text-text-subtle">{l}</span>
              <span className="text-sm font-mono font-bold" style={{ color: c as string }}>{v as number}</span>
            </div>
          ))}
        </div>
      </CardHeader>
      {daily.length > 0 && (
        <ResponsiveContainer width="100%" height={100}>
          <BarChart data={daily} barSize={8}>
            <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#5a5a70" }} axisLine={false} tickLine={false} />
            <ReTooltip contentStyle={{ background: "#12121a", border: "1px solid #2a2a3d", borderRadius: 8, fontSize: 11 }} />
            <Bar dataKey="ok" stackId="a" fill="#10b981" />
            <Bar dataKey="unfinished" stackId="a" fill="#8888a0" />
            <Bar dataKey="truncated" stackId="a" fill="#f97316" />
            <Bar dataKey="rate_limited" stackId="a" fill="#f59e0b" />
            <Bar dataKey="errored" stackId="a" fill="#ef4444" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  );
}

// ─── OTEL Firehose ─────────────────────────────────────────────────────────

const EVENT_COLORS: Record<string, string> = {
  tool_use: "text-accent",
  tool_result: "text-status-green",
  api_error: "text-status-red",
  rate_limited: "text-status-amber",
};

export function OtelFirehose() {
  const [events, setEvents] = useState<OtelEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const es = new EventSource("/api/firehose");
    esRef.current = es;

    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener("event", (e) => {
      try {
        const ev = JSON.parse(e.data) as OtelEvent;
        setEvents(prev => [ev, ...prev].slice(0, 100));
      } catch { /* ignore */ }
    });

    return () => es.close();
  }, []);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>OTEL Firehose</CardTitle>
          <div className={`flex items-center gap-1.5 text-xs font-mono ${connected ? "text-status-green" : "text-text-subtle"}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${connected ? "bg-status-green animate-pulse" : "bg-text-subtle"}`} />
            {connected ? "live" : "connecting"}
          </div>
        </div>
      </CardHeader>
      {events.length === 0 ? (
        <EmptyState message="Waiting for events" detail="OTEL events stream in as Claude Code runs." />
      ) : (
        <div ref={listRef} className="space-y-0.5 max-h-72 overflow-y-auto font-mono text-xs">
          {events.map((ev) => (
            <div key={ev.id} className="flex items-center gap-2 py-0.5 border-b border-border/20">
              <span className="text-text-subtle shrink-0">{new Date(ev.timestamp).toLocaleTimeString()}</span>
              <span className={EVENT_COLORS[ev.event_name] ?? "text-text-dim"}>{ev.event_name}</span>
              {ev.tool_name && <span className="text-text-subtle truncate">{ev.tool_name}</span>}
              {ev.error_message && <span className="text-status-red truncate ml-auto">{ev.error_message}</span>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ─── Unified Failures ──────────────────────────────────────────────────────

export function UnifiedFailures() {
  const { data, isLoading } = useSessions({ has_errors: "true", limit: "10" });
  const sessions = data?.sessions ?? [];

  if (isLoading) return <SkeletonCard />;

  return (
    <Card>
      <CardHeader><CardTitle>Sessions with Errors</CardTitle></CardHeader>
      {sessions.length === 0
        ? <EmptyState message="No error sessions" detail="Clean run!" />
        : (
          <div className="space-y-1">
            {sessions.map((s: Session) => (
              <Link
                key={s.session_id}
                to="/sessions/$id"
                params={{ id: s.session_id }}
                className="flex items-center gap-3 py-1.5 border-b border-border/40 hover:bg-surface-2/40 transition-colors group"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-text truncate group-hover:text-accent">{s.title ?? `session:${s.session_id.slice(0, 8)}`}</p>
                  {s.cwd && <p className="text-xs text-text-subtle font-mono truncate">{s.cwd.replace(/^\/(?:home|Users)\/[^/]+/, "~")}</p>}
                </div>
                <Badge color="red">{s.error_count} err</Badge>
                <span className="text-xs font-mono text-text-subtle">{relTime(s.started_at)}</span>
              </Link>
            ))}
          </div>
        )
      }
    </Card>
  );
}
