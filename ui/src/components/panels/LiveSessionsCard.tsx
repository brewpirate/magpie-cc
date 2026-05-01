import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Eye } from "lucide-react";
import { useLiveSessions, useSessionDetails } from "@/hooks/useQueries";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Sheet } from "@/components/ui/Sheet";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import type { LiveSession } from "@/lib/api";

function relTime(ts: string | null) {
  if (!ts) return "—";
  const d = Date.now() - new Date(ts).getTime();
  if (d < 60_000) return `${Math.floor(d/1000)}s ago`;
  return `${Math.floor(d/60_000)}m ago`;
}

function SessionDrawer({ session, onClose }: { session: LiveSession; onClose: () => void }) {
  const { data, isLoading } = useSessionDetails(session.session_id);
  const d = data as { session: LiveSession; tools: Array<{tool_use_id:string;tool_name:string;ts:string;duration_ms:number|null;error:string|null}> } | undefined;
  return (
    <Sheet open title={session.title ?? `Session ${session.session_id.slice(0,8)}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div><span className="kicker">CWD</span><p className="font-mono text-text-dim mt-0.5 truncate">{session.cwd ?? "—"}</p></div>
          <div><span className="kicker">Model</span><p className="font-mono text-text-dim mt-0.5">{session.model ?? "—"}</p></div>
          <div><span className="kicker">Tokens</span><p className="font-mono text-text mt-0.5">{session.total_tokens.toLocaleString()}</p></div>
          <div><span className="kicker">Started</span><p className="font-mono text-text-dim mt-0.5">{relTime(session.started_at)}</p></div>
        </div>

        <div>
          <p className="kicker mb-2">Tool Timeline</p>
          {isLoading ? <Skeleton className="h-32" /> : (
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {d?.tools.map((t) => (
                <div key={t.tool_use_id} className="flex items-center gap-2 text-xs py-1 border-b border-border/40">
                  <span className="font-mono text-text-subtle shrink-0">{new Date(t.ts).toLocaleTimeString()}</span>
                  <span className={`font-mono font-medium ${t.error ? "text-status-red" : "text-accent"}`}>{t.tool_name}</span>
                  {t.duration_ms != null && <span className="text-text-subtle ml-auto">{t.duration_ms}ms</span>}
                  {t.error && <Badge color="red" className="ml-auto">err</Badge>}
                </div>
              ))}
              {(!d?.tools.length) && <p className="text-xs text-text-subtle py-2">No tool calls yet</p>}
            </div>
          )}
        </div>

        <div className="mt-4 p-3 rounded-lg bg-surface-2 border border-border text-xs text-text-dim">
          Read-only — this session is interactive. Follow-up messaging via dashboard is coming in Phase 2.
        </div>
      </div>
    </Sheet>
  );
}

export function LiveSessionsCard() {
  const { data, isLoading } = useLiveSessions();
  const [selected, setSelected] = useState<LiveSession | null>(null);
  const sessions = data?.sessions ?? [];

  return (
    <>
      <Card>
        <CardHeader><CardTitle>Live Sessions</CardTitle></CardHeader>
        {isLoading ? <Skeleton className="h-20" /> :
          sessions.length === 0 ? <EmptyState message="No active sessions" detail="Start a Claude Code session to see it here." /> : (
            <div className="space-y-2">
              {sessions.map(s => (
                <div key={s.session_id} className="flex items-stretch gap-1.5">
                  <Link
                    to="/sessions/$id"
                    params={{ id: s.session_id }}
                    className="flex-1 flex items-center gap-3 px-3 py-2.5 rounded-lg bg-surface-2 hover:bg-border transition-colors min-w-0"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-text truncate">{s.title ?? `Session ${s.session_id.slice(0,8)}`}</p>
                      <p className="text-xs text-text-subtle font-mono truncate">{s.cwd?.replace(/^\/(?:home|Users)\/[^/]+/, "~") ?? "—"}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono text-text-dim">{s.total_tokens.toLocaleString()}t</span>
                      {s.current_tool && <Badge color="cyan">{s.current_tool}</Badge>}
                    </div>
                  </Link>
                  <button
                    onClick={() => setSelected(s)}
                    title="Quick preview"
                    aria-label="Quick preview"
                    className="px-2 rounded-lg bg-surface-2 hover:bg-border text-text-subtle hover:text-text transition-colors"
                  >
                    <Eye size={14} />
                  </button>
                </div>
              ))}
            </div>
          )
        }
      </Card>
      {selected && <SessionDrawer session={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
